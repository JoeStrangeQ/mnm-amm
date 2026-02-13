#![no_main]
use libfuzzer_sys::fuzz_target;
use mnm_amm_verify::bin_math::{*, max_safe_bin_id};

#[derive(arbitrary::Arbitrary, Debug)]
struct BinMathInput {
    a: u128,
    b: u128,
    bin_id: i32,
    bin_step: u16,
    amount: u64,
    fee_bps: u16,
}

fuzz_target!(|input: BinMathInput| {
    // 1. q64_mul should never panic
    let _ = q64_mul(input.a, input.b);

    // 2. q64_div should never panic (even div by zero)
    let _ = q64_div(input.a, input.b);

    // 3. q64_mul commutativity
    assert_eq!(q64_mul(input.a, input.b), q64_mul(input.b, input.a));

    // 4. q64_mul identity: a * 1 == a (within Q64.64)
    let mul_one = q64_mul(input.a, Q64_ONE);
    assert_eq!(mul_one, input.a, "Q64_ONE identity failed for a={}", input.a);

    // 5. compute_fee must never exceed input
    let fee = compute_fee(input.amount, input.fee_bps);
    if input.fee_bps <= 10000 {
        assert!(
            fee <= input.amount,
            "Fee {} exceeded amount {} at fee_bps={}",
            fee, input.amount, input.fee_bps
        );
    }

    // 6. get_price_from_bin_id should never panic for ANY input
    let clamped_step = if input.bin_step == 0 { 1 } else { input.bin_step.min(500) };
    let price = get_price_from_bin_id(input.bin_id, clamped_step);
    assert!(price > 0, "Price must be positive for bin_id={}, step={}", input.bin_id, clamped_step);

    // 7. Price monotonicity within safe range
    let max_bin = max_safe_bin_id(clamped_step);
    let clamped_id = input.bin_id.clamp(-max_bin, max_bin);
    if clamped_id < max_bin {
        let price_cur = get_price_from_bin_id(clamped_id, clamped_step);
        let price_next = get_price_from_bin_id(clamped_id + 1, clamped_step);
        assert!(
            price_next >= price_cur,
            "Price not monotonic: bin {} price {} > bin {} price {}",
            clamped_id, price_cur, clamped_id + 1, price_next
        );
    }

    // 8. Swap amount conservation
    let liq_x = (input.amount >> 1).max(1);
    let liq_y = (input.amount >> 1).max(1);
    if price > 0 && input.amount > 0 {
        let (out, consumed) = compute_swap_amount(input.amount, liq_x, liq_y, price, true);
        assert!(consumed <= input.amount, "Consumed {} > input {}", consumed, input.amount);
        assert!(out <= liq_y, "Output {} > liquidity_y {}", out, liq_y);

        let (out2, consumed2) = compute_swap_amount(input.amount, liq_x, liq_y, price, false);
        assert!(consumed2 <= input.amount, "Consumed2 {} > input {}", consumed2, input.amount);
        assert!(out2 <= liq_x, "Output2 {} > liquidity_x {}", out2, liq_x);
    }
});
