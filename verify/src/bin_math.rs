/// Bin pricing math using Q64.64 fixed-point arithmetic.
///
/// Price of bin = (1 + bin_step/10000)^bin_id
/// Computed via binary exponentiation for O(log n) performance.
/// No heap allocation. Pure math.

/// Q64.64 fixed-point constant: 1.0
pub const Q64_ONE: u128 = 1u128 << 64;

/// Maximum safe bin ID for a given bin_step.
pub fn max_safe_bin_id(bin_step: u16) -> i32 {
    if bin_step == 0 {
        return i32::MAX;
    }
    let max = 440000i64 / (bin_step as i64);
    max.min(100_000) as i32
}

/// Compute the price for a bin using Q64.64 fixed-point.
/// price = (1 + bin_step/10000) ^ bin_id
/// Returns price in Q64.64 format.
pub fn get_price_from_bin_id(bin_id: i32, bin_step: u16) -> u128 {
    let max_bin = max_safe_bin_id(bin_step);
    if bin_id > max_bin {
        return u128::MAX;
    }
    if bin_id < -max_bin {
        return 1;
    }
    // base = 1 + bin_step / 10000 in Q64.64
    // bin_step is in basis points, e.g., 10 = 0.10%
    let base = Q64_ONE + (Q64_ONE * bin_step as u128) / 10000;

    if bin_id == 0 {
        return Q64_ONE;
    }

    let abs_exp = bin_id.unsigned_abs();
    let result = pow_q64(base, abs_exp);

    if bin_id < 0 {
        // For negative exponents: 1/result in Q64.64
        q64_div(Q64_ONE, result)
    } else {
        result
    }
}

/// Binary exponentiation in Q64.64.
fn pow_q64(base: u128, exp: u32) -> u128 {
    if exp == 0 {
        return Q64_ONE;
    }

    let mut result = Q64_ONE;
    let mut b = base;
    let mut e = exp;

    while e > 0 {
        if e & 1 == 1 {
            result = q64_mul(result, b);
        }
        b = q64_mul(b, b);
        e >>= 1;
    }

    result
}

/// Multiply two Q64.64 numbers: (a * b) >> 64
/// Uses split multiplication to handle the 256-bit intermediate result.
pub fn q64_mul(a: u128, b: u128) -> u128 {
    let a_lo = a & 0xFFFFFFFFFFFFFFFF;
    let a_hi = a >> 64;
    let b_lo = b & 0xFFFFFFFFFFFFFFFF;
    let b_hi = b >> 64;

    // a * b = a_hi*b_hi*2^128 + (a_hi*b_lo + a_lo*b_hi)*2^64 + a_lo*b_lo
    // >> 64 = a_hi*b_hi*2^64 + a_hi*b_lo + a_lo*b_hi + (a_lo*b_lo >> 64)
    let lo_lo = a_lo * b_lo;
    let lo_hi = a_lo * b_hi;
    let hi_lo = a_hi * b_lo;
    let hi_hi = a_hi * b_hi;

    let mid = lo_hi.saturating_add(hi_lo).saturating_add(lo_lo >> 64);
    hi_hi.checked_shl(64).unwrap_or(0).saturating_add(mid)
}

/// Divide in Q64.64: (a << 64) / b
/// Uses split division to handle 256-bit numerator without overflow.
pub fn q64_div(a: u128, b: u128) -> u128 {
    if b == 0 {
        return u128::MAX; // Saturate on division by zero
    }

    // We need (a << 64) / b, but a << 64 overflows u128 when a >= 2^64.
    // Split: a = a_hi * 2^64 + a_lo
    // (a << 64) = a_hi * 2^128 + a_lo * 2^64
    // result = (a_hi * 2^128) / b + (a_lo * 2^64) / b
    // For (a_hi * 2^128) / b: q = a_hi * (2^128 / b) approximately
    // Use: a_hi * 2^128 / b = a_hi * ((u128::MAX / b) + 1) approximately

    let a_hi = a >> 64;
    let a_lo = a & 0xFFFFFFFFFFFFFFFF;

    if a_hi == 0 {
        // Simple case: a fits in 64 bits, a << 64 fits in u128
        return (a << 64) / b;
    }

    // For the high part: a_hi * 2^128 / b
    // = a_hi * (2^128 / b)
    // 2^128 / b = (u128::MAX / b) + adjustment
    let q_unit = u128::MAX / b; // floor(2^128 - 1 / b)
    let r_unit = u128::MAX % b; // remainder

    // a_hi * floor((2^128-1)/b) + a_hi * adjustment
    let hi_quotient = a_hi.checked_mul(q_unit).unwrap_or(u128::MAX);
    let hi_remainder = a_hi
        .checked_mul(r_unit.saturating_add(1))
        .unwrap_or(u128::MAX);

    // For the low part: a_lo << 64 fits in u128 since a_lo < 2^64
    let lo_result = (a_lo << 64) / b;
    let lo_carry = (a_lo << 64) % b;

    // Combine — use checked add to avoid overflow
    let carry_result = match hi_remainder.checked_add(lo_carry) {
        Some(sum) => sum / b,
        None => {
            // hi_remainder + lo_carry overflows u128, do it in two parts
            let q1 = hi_remainder / b;
            let r1 = hi_remainder % b;
            let q2 = (r1.saturating_add(lo_carry)) / b;
            q1.saturating_add(q2)
        }
    };
    hi_quotient
        .saturating_add(lo_result)
        .saturating_add(carry_result)
}

/// Compute swap output for a single bin.
/// If swap_x_to_y: user sends X, receives Y. price determines exchange rate.
/// If swap_y_to_x: user sends Y, receives X.
/// Returns (amount_out, amount_consumed_in).
pub fn compute_swap_amount(
    amount_in: u64,
    liquidity_x: u64,
    liquidity_y: u64,
    price: u128, // Q64.64
    swap_x_to_y: bool,
) -> (u64, u64) {
    if swap_x_to_y {
        // User sends X, receives Y
        // amount_y_out = amount_x_in * price (capped by available Y)
        // q64_mul already shifts >> 64, and amount_in is a plain u64 (not Q64.64)
        let amount_y_out_full = q64_mul(amount_in as u128, price);
        let amount_y_out = amount_y_out_full.min(liquidity_y as u128) as u64;

        // How much X was actually consumed
        let amount_x_consumed = if amount_y_out == liquidity_y {
            // Consumed all Y, compute how much X that cost
            let cost = (q64_div(liquidity_y as u128, price)) as u64;
            cost.min(amount_in)
        } else {
            amount_in
        };

        (amount_y_out, amount_x_consumed)
    } else {
        // User sends Y, receives X
        // amount_x_out = amount_y_in / price
        let amount_x_out_full = q64_div(amount_in as u128, price) as u64;
        let amount_x_out = amount_x_out_full.min(liquidity_x);

        let amount_y_consumed = if amount_x_out == liquidity_x {
            let cost = q64_mul(liquidity_x as u128, price);
            (cost as u64).min(amount_in)
        } else {
            amount_in
        };

        (amount_x_out, amount_y_consumed)
    }
}

/// Compute fee amount from input.
pub fn compute_fee(amount: u64, fee_bps: u16) -> u64 {
    ((amount as u128 * fee_bps as u128) / 10000) as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_price_at_bin_zero() {
        let price = get_price_from_bin_id(0, 10);
        assert_eq!(price, Q64_ONE);
    }

    #[test]
    fn test_price_positive_bin() {
        // bin_step=10 (0.10%), bin_id=1 => price = 1.001
        let price = get_price_from_bin_id(1, 10);
        // Expected: 1.001 * 2^64 = 18_464_988_003_175_083_828
        // Allow small rounding: should be very close to Q64_ONE * 10001 / 10000
        let expected = Q64_ONE + Q64_ONE / 1000;
        let diff = if price > expected {
            price - expected
        } else {
            expected - price
        };
        // Rounding error should be < 2
        assert!(
            diff < 2,
            "price={}, expected={}, diff={}",
            price,
            expected,
            diff
        );
    }

    #[test]
    fn test_price_negative_bin() {
        // Negative bin should give price < 1.0
        let price = get_price_from_bin_id(-1, 10);
        assert!(price < Q64_ONE);
        assert!(price > Q64_ONE * 99 / 100); // Should be close to 1.0
    }

    #[test]
    fn test_price_symmetry() {
        // price(+n) * price(-n) should be approximately Q64_ONE^2 >> 64 = Q64_ONE
        let pos = get_price_from_bin_id(100, 10);
        let neg = get_price_from_bin_id(-100, 10);
        let product = q64_mul(pos, neg);
        let diff = if product > Q64_ONE {
            product - Q64_ONE
        } else {
            Q64_ONE - product
        };
        // Allow some rounding error, but should be very close
        assert!(
            diff < Q64_ONE / 1000,
            "product={}, Q64_ONE={}, diff={}",
            product,
            Q64_ONE,
            diff
        );
    }

    #[test]
    fn test_compute_fee() {
        // 30 bps on 10000 = 30
        assert_eq!(compute_fee(10000, 30), 30);
        // 100 bps on 10000 = 100
        assert_eq!(compute_fee(10000, 100), 100);
        // 0 fee
        assert_eq!(compute_fee(10000, 0), 0);
    }

    #[test]
    fn test_swap_x_to_y_partial() {
        // price = 2.0 in Q64.64
        let price = Q64_ONE * 2;
        // 100 X in, 1000 Y available => should get 200 Y out, consume all 100 X
        let (y_out, x_consumed) = compute_swap_amount(100, 0, 1000, price, true);
        assert_eq!(y_out, 200);
        assert_eq!(x_consumed, 100);
    }

    #[test]
    fn test_swap_x_to_y_capped() {
        // price = 2.0, 100 X in, only 50 Y available => capped
        let price = Q64_ONE * 2;
        let (y_out, x_consumed) = compute_swap_amount(100, 0, 50, price, true);
        assert_eq!(y_out, 50);
        assert!(x_consumed <= 100);
        assert!(x_consumed >= 25); // 50 Y / 2.0 price = 25 X
    }

    #[test]
    fn test_swap_y_to_x() {
        // price = 2.0, 200 Y in, 1000 X available => should get 100 X out
        let price = Q64_ONE * 2;
        let (x_out, y_consumed) = compute_swap_amount(200, 1000, 0, price, false);
        assert_eq!(x_out, 100);
        assert_eq!(y_consumed, 200);
    }

    #[test]
    fn test_q64_mul_identity() {
        assert_eq!(q64_mul(Q64_ONE, Q64_ONE), Q64_ONE);
    }

    #[test]
    fn test_q64_div_identity() {
        assert_eq!(q64_div(Q64_ONE, Q64_ONE), Q64_ONE);
    }

    #[test]
    fn test_q64_div_by_zero() {
        assert_eq!(q64_div(Q64_ONE, 0), u128::MAX);
    }
}

#[cfg(kani)]
mod kani_proofs {
    use super::*;

    #[kani::proof]
    fn verify_q64_mul_no_panic() {
        let a: u128 = kani::any();
        let b: u128 = kani::any();
        let _result = q64_mul(a, b);
    }

    #[kani::proof]
    fn verify_q64_div_no_panic() {
        let a: u128 = kani::any();
        let b: u128 = kani::any();
        let result = q64_div(a, b);
        if b == 0 {
            assert!(result == u128::MAX);
        }
    }

    #[kani::proof]
    fn verify_q64_mul_commutative() {
        let a: u128 = kani::any();
        let b: u128 = kani::any();
        assert!(q64_mul(a, b) == q64_mul(b, a));
    }

    #[kani::proof]
    fn verify_compute_fee_bounded() {
        let amount: u64 = kani::any();
        let fee_bps: u16 = kani::any();
        let fee = compute_fee(amount, fee_bps);
        assert!(fee <= amount);
        if fee_bps == 0 {
            assert!(fee == 0);
        }
    }

    #[kani::proof]
    fn verify_compute_swap_amount_invariant() {
        let amount_in: u64 = kani::any();
        let liquidity_x: u64 = kani::any();
        let liquidity_y: u64 = kani::any();
        let price: u128 = kani::any();
        let swap_x_to_y: bool = kani::any();
        kani::assume(price > 0);
        kani::assume(price < (u128::MAX >> 1));
        let (_amount_out, amount_consumed) =
            compute_swap_amount(amount_in, liquidity_x, liquidity_y, price, swap_x_to_y);
        assert!(amount_consumed <= amount_in);
    }

    #[kani::proof]
    #[kani::unwind(11)] // pow_q64 loop iterates at most ceil(log2(500)) = 9 times + margin
    fn verify_get_price_positive() {
        let bin_id: i32 = kani::any();
        let bin_step: u16 = kani::any();
        kani::assume(bin_id >= -10 && bin_id <= 10); // Narrow range for tractability
        kani::assume(bin_step >= 1 && bin_step <= 100);
        let price = get_price_from_bin_id(bin_id, bin_step);
        assert!(price > 0);
        if bin_id == 0 {
            assert!(price == Q64_ONE);
        }
    }
}
