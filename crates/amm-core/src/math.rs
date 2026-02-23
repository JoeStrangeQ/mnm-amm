//! Q64.64 fixed-point bin math — exact mirror of on-chain logic.

/// Q64.64 fixed-point 1.0
pub const Q64_ONE: u128 = 1u128 << 64;

pub fn max_safe_bin_id(bin_step: u16) -> i32 {
    if bin_step == 0 {
        return i32::MAX;
    }
    (440000i64 / bin_step as i64).min(100_000) as i32
}

pub fn get_price_from_bin_id(bin_id: i32, bin_step: u16) -> u128 {
    let max_bin = max_safe_bin_id(bin_step);
    if bin_id > max_bin {
        return u128::MAX;
    }
    if bin_id < -max_bin {
        return 1;
    }
    if bin_id == 0 {
        return Q64_ONE;
    }

    let base = Q64_ONE + (Q64_ONE * bin_step as u128) / 10000;
    let result = pow_q64(base, bin_id.unsigned_abs());
    if bin_id < 0 {
        q64_div(Q64_ONE, result)
    } else {
        result
    }
}

fn pow_q64(base: u128, exp: u32) -> u128 {
    if exp == 0 {
        return Q64_ONE;
    }
    let (mut result, mut b, mut e) = (Q64_ONE, base, exp);
    while e > 0 {
        if e & 1 == 1 {
            result = q64_mul(result, b);
        }
        b = q64_mul(b, b);
        e >>= 1;
    }
    result
}

pub fn q64_mul(a: u128, b: u128) -> u128 {
    let (a_lo, a_hi) = (a & 0xFFFFFFFFFFFFFFFF, a >> 64);
    let (b_lo, b_hi) = (b & 0xFFFFFFFFFFFFFFFF, b >> 64);
    let mid = (a_lo * b_hi)
        .saturating_add(a_hi * b_lo)
        .saturating_add((a_lo * b_lo) >> 64);
    (a_hi * b_hi)
        .checked_shl(64)
        .unwrap_or(0)
        .saturating_add(mid)
}

pub fn q64_div(a: u128, b: u128) -> u128 {
    if b == 0 {
        return u128::MAX;
    }
    let (a_hi, a_lo) = (a >> 64, a & 0xFFFFFFFFFFFFFFFF);
    if a_hi == 0 {
        return (a << 64) / b;
    }
    let q_unit = u128::MAX / b;
    let r_unit = u128::MAX % b;
    let hi_q = a_hi.checked_mul(q_unit).unwrap_or(u128::MAX);
    let hi_r = a_hi
        .checked_mul(r_unit.saturating_add(1))
        .unwrap_or(u128::MAX);
    let lo_result = (a_lo << 64) / b;
    let lo_carry = (a_lo << 64) % b;
    let carry = match hi_r.checked_add(lo_carry) {
        Some(sum) => sum / b,
        None => {
            let q1 = hi_r / b;
            let r1 = hi_r % b;
            q1.saturating_add(r1.saturating_add(lo_carry) / b)
        }
    };
    hi_q.saturating_add(lo_result).saturating_add(carry)
}

pub fn compute_swap_amount(
    amount_in: u64,
    liq_x: u64,
    liq_y: u64,
    price: u128,
    swap_x_to_y: bool,
) -> (u64, u64) {
    if swap_x_to_y {
        let out_full = q64_mul(amount_in as u128, price);
        let out = out_full.min(liq_y as u128) as u64;
        let consumed = if out == liq_y {
            (q64_div(liq_y as u128, price) as u64).min(amount_in)
        } else {
            amount_in
        };
        (out, consumed)
    } else {
        let out_full = q64_div(amount_in as u128, price) as u64;
        let out = out_full.min(liq_x);
        let consumed = if out == liq_x {
            (q64_mul(liq_x as u128, price) as u64).min(amount_in)
        } else {
            amount_in
        };
        (out, consumed)
    }
}

pub fn compute_fee(amount: u64, fee_bps: u16) -> u64 {
    ((amount as u128 * fee_bps as u128) / 10000) as u64
}

/// Find the next set bit in a u64 bitmap.
pub fn next_set_bit_u64(bitmap: u64, from: u32, direction: bool) -> Option<u32> {
    if from >= 64 {
        return None;
    }
    if direction {
        let masked = bitmap & (!0u64 << from);
        if masked != 0 {
            Some(masked.trailing_zeros())
        } else {
            None
        }
    } else {
        let mask = if from == 63 {
            !0u64
        } else {
            (1u64 << (from + 1)) - 1
        };
        let masked = bitmap & mask;
        if masked != 0 {
            Some(63 - masked.leading_zeros())
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn price_at_zero() {
        assert_eq!(get_price_from_bin_id(0, 10), Q64_ONE);
    }

    #[test]
    fn price_positive() {
        let p = get_price_from_bin_id(1, 10);
        let expected = Q64_ONE + Q64_ONE / 1000;
        assert!((p as i128 - expected as i128).unsigned_abs() < 2);
    }

    #[test]
    fn price_symmetry() {
        let pos = get_price_from_bin_id(100, 10);
        let neg = get_price_from_bin_id(-100, 10);
        let product = q64_mul(pos, neg);
        assert!((product as i128 - Q64_ONE as i128).unsigned_abs() < (Q64_ONE / 1000));
    }

    #[test]
    fn fee_basic() {
        assert_eq!(compute_fee(10000, 30), 30);
        assert_eq!(compute_fee(10000, 100), 100);
    }

    #[test]
    fn swap_x_to_y() {
        let (out, consumed) = compute_swap_amount(100, 0, 1000, Q64_ONE * 2, true);
        assert_eq!(out, 200);
        assert_eq!(consumed, 100);
    }

    #[test]
    fn bitmap_search() {
        let bm: u64 = 0b1010;
        assert_eq!(next_set_bit_u64(bm, 0, true), Some(1));
        assert_eq!(next_set_bit_u64(bm, 2, true), Some(3));
        assert_eq!(next_set_bit_u64(bm, 3, false), Some(3));
    }
}
