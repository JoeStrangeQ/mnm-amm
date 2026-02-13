/// Fee accumulator math for per-bin fee tracking.
///
/// Uses Q64.64 fixed-point fee growth accumulators with wrapping arithmetic
/// to handle overflow gracefully (same approach as Uniswap V3).

/// Update global fee growth accumulator.
/// fee_growth += (fee_amount << 64) / total_liquidity
pub fn update_fee_growth(fee_growth_global: u128, fee_amount: u64, total_liquidity: u64) -> u128 {
    if total_liquidity == 0 {
        return fee_growth_global;
    }
    let delta = ((fee_amount as u128) << 64) / total_liquidity as u128;
    fee_growth_global.wrapping_add(delta)
}

/// Compute fees owed to a position based on fee growth delta.
/// fees = (fee_growth_current - fee_growth_checkpoint) * liquidity >> 64
pub fn compute_fees_owed(
    fee_growth_current: u128,
    fee_growth_checkpoint: u128,
    liquidity: u64,
) -> u64 {
    let delta = fee_growth_current.wrapping_sub(fee_growth_checkpoint);
    // Use split multiplication to avoid overflow: (delta * liquidity) >> 64
    let delta_hi = delta >> 64;
    let delta_lo = delta & 0xFFFFFFFFFFFFFFFF;
    let liq = liquidity as u128;
    // (delta_hi * 2^64 + delta_lo) * liq >> 64
    // = delta_hi * liq + (delta_lo * liq) >> 64
    let hi_part = delta_hi.saturating_mul(liq);
    let lo_part = (delta_lo * liq) >> 64;
    hi_part.saturating_add(lo_part) as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_update_fee_growth_zero_liquidity() {
        // No liquidity => fee growth unchanged
        let result = update_fee_growth(100, 50, 0);
        assert_eq!(result, 100);
    }

    #[test]
    fn test_update_fee_growth_basic() {
        // 100 fee, 100 liquidity => delta = (100 << 64) / 100 = 1 << 64
        let result = update_fee_growth(0, 100, 100);
        assert_eq!(result, 1u128 << 64);
    }

    #[test]
    fn test_compute_fees_owed_basic() {
        // delta = 1 << 64, liquidity = 50 => fees = 50
        let fees = compute_fees_owed(1u128 << 64, 0, 50);
        assert_eq!(fees, 50);
    }

    #[test]
    fn test_compute_fees_owed_wrapping() {
        // Test wrapping subtraction: current < checkpoint due to overflow
        let checkpoint = u128::MAX - 10;
        let current = 10;
        // delta = 10 - (MAX - 10) wrapping = 21
        let fees = compute_fees_owed(current, checkpoint, 1);
        // delta = 21, liquidity = 1 => fees = (21 * 1) >> 64 = 0 (very small delta)
        assert_eq!(fees, 0);

        // With a meaningful delta after wrapping
        let checkpoint2 = u128::MAX - (1u128 << 64) + 1;
        let current2 = 0u128;
        // wrapping delta = 0 - (MAX - 2^64 + 1) = 2^64 - 1... approximately 1 << 64
        let fees2 = compute_fees_owed(current2, checkpoint2, 100);
        // Should be approximately 100
        assert!(fees2 >= 99 && fees2 <= 100, "fees2={}", fees2);
    }

    #[test]
    fn test_fee_accumulation_round_trip() {
        // Simulate: 1000 fees distributed across 500 liquidity
        let growth = update_fee_growth(0, 1000, 500);
        // Position with 250 liquidity should get 500 fees
        let owed = compute_fees_owed(growth, 0, 250);
        assert_eq!(owed, 500);
    }

    #[test]
    fn test_multiple_fee_updates() {
        // Two fee events: 100 then 200, total_liquidity=100
        let growth1 = update_fee_growth(0, 100, 100);
        let growth2 = update_fee_growth(growth1, 200, 100);
        // Position with 100 liquidity should get 300 total
        let owed = compute_fees_owed(growth2, 0, 100);
        assert_eq!(owed, 300);
    }
}

#[cfg(kani)]
mod kani_proofs {
    use super::*;

    #[kani::proof]
    fn verify_update_fee_growth_correctness() {
        let fee_growth_global: u128 = kani::any();
        let fee_amount: u64 = kani::any();
        let total_liquidity: u64 = kani::any();
        let result = update_fee_growth(fee_growth_global, fee_amount, total_liquidity);
        if total_liquidity == 0 {
            assert!(result == fee_growth_global);
        } else {
            let delta = ((fee_amount as u128) << 64) / total_liquidity as u128;
            assert!(result == fee_growth_global.wrapping_add(delta));
        }
    }

    #[kani::proof]
    fn verify_compute_fees_owed_zero_liquidity() {
        let a: u128 = kani::any();
        let b: u128 = kani::any();
        assert!(compute_fees_owed(a, b, 0) == 0);
    }

    #[kani::proof]
    fn verify_identical_growth_zero_fees() {
        let fee_growth: u128 = kani::any();
        let liquidity: u64 = kani::any();
        assert!(compute_fees_owed(fee_growth, fee_growth, liquidity) == 0);
    }

    #[kani::proof]
    fn verify_zero_fee_no_change() {
        let fee_growth_global: u128 = kani::any();
        let total_liquidity: u64 = kani::any();
        assert!(update_fee_growth(fee_growth_global, 0, total_liquidity) == fee_growth_global);
    }
}
