//! Swap simulation engine.
//!
//! Given pool + bin array state, simulates a swap and returns the quote.
//! Exact mirror of on-chain swap logic (sans token transfers + fee accounting).

use crate::math;
use crate::state::{Bin, BinArray, PoolState, BINS_PER_ARRAY, MAX_BIN_CROSSINGS};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SwapDirection {
    XtoY,
    YtoX,
}

#[derive(Clone, Debug)]
pub struct QuoteInput {
    pub amount_in: u64,
    pub direction: SwapDirection,
}

#[derive(Clone, Debug, Default)]
pub struct QuoteOutput {
    /// Amount of input token consumed.
    pub in_amount: u64,
    /// Amount of output token received.
    pub out_amount: u64,
    /// Total fee deducted from input.
    pub fee_amount: u64,
    /// True if the swap could not be fully filled.
    pub not_enough_liquidity: bool,
    /// Fee as a fraction of total input (0.0 – 1.0).
    pub fee_pct: f64,
    /// Active bin after swap.
    pub final_active_bin: i32,
    /// Number of bin crossings used.
    pub crossings: u8,
}

/// Simulate a swap against pool state and one or more bin arrays.
///
/// For single-array swaps, use `simulate_swap`. For swaps that may cross
/// array boundaries, use `simulate_swap_multi` with all relevant arrays.
pub fn simulate_swap(
    pool: &PoolState,
    bin_array: &BinArray,
    input: &QuoteInput,
) -> Option<QuoteOutput> {
    simulate_swap_multi(pool, &[bin_array], input)
}

/// Simulate a swap across multiple bin arrays.
///
/// `bin_arrays` should contain the arrays covering the active bin and adjacent
/// arrays in the swap direction. Order doesn't matter — they're looked up by index.
pub fn simulate_swap_multi(
    pool: &PoolState,
    bin_arrays: &[&BinArray],
    input: &QuoteInput,
) -> Option<QuoteOutput> {
    let swap_x_to_y = input.direction == SwapDirection::XtoY;
    let total_fee_bps = pool.lp_fee_bps + pool.protocol_fee_bps;

    let mut remaining = input.amount_in;
    let mut total_out: u64 = 0;
    let mut total_fee: u64 = 0;
    let mut crossings: u8 = 0;
    let mut cur_bin = pool.active_bin_id;

    // Build a map of array_index → cloned bins + active_bins bitmap
    struct SimArray {
        bins: [Bin; BINS_PER_ARRAY],
        active_bins: u64,
    }
    let mut sim_arrays: Vec<(i32, SimArray)> = bin_arrays
        .iter()
        .map(|ba| {
            (
                ba.index,
                SimArray {
                    bins: ba.bins,
                    active_bins: ba.active_bins,
                },
            )
        })
        .collect();

    // Helper: find sim array by index
    fn find_array(arrays: &mut [(i32, SimArray)], idx: i32) -> Option<&mut SimArray> {
        arrays.iter_mut().find(|(i, _)| *i == idx).map(|(_, a)| a)
    }

    while remaining > 0 && crossings <= MAX_BIN_CROSSINGS {
        let arr_idx = cur_bin.div_euclid(BINS_PER_ARRAY as i32);
        let arr = match find_array(&mut sim_arrays, arr_idx) {
            Some(a) => a as *mut SimArray, // Need raw pointer to avoid borrow issues in loop
            None => break,                 // Don't have this array — can't continue
        };
        let arr = unsafe { &mut *arr };

        let inner = cur_bin.rem_euclid(BINS_PER_ARRAY as i32) as usize;
        let bin = &mut arr.bins[inner];
        let price = math::get_price_from_bin_id(cur_bin, pool.bin_step);

        let fee = math::compute_fee(remaining, total_fee_bps);
        let after_fee = remaining.saturating_sub(fee);

        let (out, consumed) = math::compute_swap_amount(
            after_fee,
            bin.liquidity_x,
            bin.liquidity_y,
            price,
            swap_x_to_y,
        );

        if swap_x_to_y {
            bin.liquidity_x = bin.liquidity_x.saturating_add(consumed);
            bin.liquidity_y = bin.liquidity_y.saturating_sub(out);
        } else {
            bin.liquidity_y = bin.liquidity_y.saturating_add(consumed);
            bin.liquidity_x = bin.liquidity_x.saturating_sub(out);
        }

        let (fee_actual, consumed_with_fee) = if consumed >= after_fee {
            (fee, remaining)
        } else {
            let f = math::compute_fee(consumed, total_fee_bps);
            (f, consumed.saturating_add(f))
        };

        total_fee = total_fee.saturating_add(fee_actual);
        total_out = total_out.saturating_add(out);
        remaining = remaining.saturating_sub(consumed_with_fee);

        let exhausted = if swap_x_to_y {
            bin.liquidity_y == 0
        } else {
            bin.liquidity_x == 0
        };
        if exhausted && remaining > 0 {
            crossings += 1;
            if crossings > MAX_BIN_CROSSINGS {
                break;
            }

            let idx = cur_bin.rem_euclid(BINS_PER_ARRAY as i32) as u32;
            let dir = !swap_x_to_y;

            // Try to find next active bin in current array
            let next = if dir {
                math::next_set_bit_u64(arr.active_bins, idx.saturating_add(1), true)
            } else if idx == 0 {
                None
            } else {
                math::next_set_bit_u64(arr.active_bins, idx - 1, false)
            };

            match next {
                Some(n) => cur_bin = arr_idx * BINS_PER_ARRAY as i32 + n as i32,
                None => {
                    // Cross into adjacent array
                    let next_arr_idx = if dir { arr_idx + 1 } else { arr_idx - 1 };
                    let next_arr = match find_array(&mut sim_arrays, next_arr_idx) {
                        Some(a) => a,
                        None => break,
                    };
                    // Find first active bin in next array
                    let start = if dir { 0 } else { 63 };
                    match math::next_set_bit_u64(next_arr.active_bins, start, dir) {
                        Some(n) => cur_bin = next_arr_idx * BINS_PER_ARRAY as i32 + n as i32,
                        None => break,
                    }
                }
            }
        } else {
            break;
        }
    }

    let in_amount = input.amount_in.saturating_sub(remaining);
    Some(QuoteOutput {
        in_amount,
        out_amount: total_out,
        fee_amount: total_fee,
        not_enough_liquidity: remaining > 0,
        fee_pct: if input.amount_in > 0 {
            total_fee as f64 / input.amount_in as f64
        } else {
            0.0
        },
        final_active_bin: cur_bin,
        crossings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use bytemuck::Zeroable;

    fn zero_pool(active_bin_id: i32, bin_step: u16, fee_bps: u16) -> PoolState {
        let mut p = PoolState::zeroed();
        p.active_bin_id = active_bin_id;
        p.bin_step = bin_step;
        p.lp_fee_bps = fee_bps;
        p
    }

    fn zero_bin_array(index: i32) -> BinArray {
        let mut ba = BinArray::zeroed();
        ba.index = index;
        ba
    }

    #[test]
    fn simple_swap_x_to_y() {
        let pool = zero_pool(0, 10, 30);
        let mut ba = zero_bin_array(0);
        // Put 1_000_000 Y in bin 0
        ba.bins[0].liquidity_y = 1_000_000;
        ba.active_bins = 1; // bit 0 set

        let input = QuoteInput {
            amount_in: 1000,
            direction: SwapDirection::XtoY,
        };
        let q = simulate_swap(&pool, &ba, &input).unwrap();

        assert!(q.out_amount > 0);
        assert!(q.fee_amount > 0);
        assert_eq!(q.not_enough_liquidity, false);
    }

    #[test]
    fn insufficient_liquidity() {
        let pool = zero_pool(0, 10, 30);
        let mut ba = zero_bin_array(0);
        ba.bins[0].liquidity_y = 10; // Very little Y
        ba.active_bins = 1;

        let input = QuoteInput {
            amount_in: 1_000_000,
            direction: SwapDirection::XtoY,
        };
        let q = simulate_swap(&pool, &ba, &input).unwrap();

        assert!(q.not_enough_liquidity);
        assert!(q.in_amount < 1_000_000);
    }

    #[test]
    fn cross_array_swap() {
        // Active bin is at the end of array 0, liquidity continues in array 1
        let pool = zero_pool(63, 10, 0); // bin 63 = last bin of array 0, no fees for simplicity
        let mut ba0 = zero_bin_array(0);
        ba0.bins[63].liquidity_y = 100; // Small amount in active bin
        ba0.active_bins = 1u64 << 63;

        let mut ba1 = zero_bin_array(-1); // X→Y goes left (decreasing bin)
        ba1.bins[63].liquidity_y = 100_000; // Lots in adjacent array
        ba1.active_bins = 1u64 << 63;

        let input = QuoteInput {
            amount_in: 1000,
            direction: SwapDirection::XtoY,
        };

        // Single array: should have insufficient liquidity
        let q1 = simulate_swap(&pool, &ba0, &input).unwrap();
        assert!(q1.not_enough_liquidity);

        // Multi array: should fill from both
        let q2 = simulate_swap_multi(&pool, &[&ba0, &ba1], &input).unwrap();
        assert!(
            q2.out_amount > q1.out_amount,
            "multi-array should get more output"
        );
    }

    #[test]
    fn wrong_bin_array() {
        let pool = zero_pool(100, 10, 30); // active_bin 100 → array index 1
        let ba = zero_bin_array(0); // but we have array 0

        let input = QuoteInput {
            amount_in: 1000,
            direction: SwapDirection::XtoY,
        };
        let q = simulate_swap(&pool, &ba, &input).unwrap();
        // Should get zero output since array doesn't match
        assert_eq!(q.out_amount, 0);
        assert!(q.not_enough_liquidity);
    }
}
