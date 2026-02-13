#![no_main]
use libfuzzer_sys::fuzz_target;
use mnm_amm_verify::bin_math::*;

#[derive(arbitrary::Arbitrary, Debug)]
struct SwapInput {
    amount_in: u64,
    liquidity_x: u64,
    liquidity_y: u64,
    bin_id: i16,      // Realistic bin range
    bin_step: u16,
    fee_bps: u16,
    swap_x_to_y: bool,
}

fuzz_target!(|input: SwapInput| {
    if input.liquidity_x == 0 || input.liquidity_y == 0 || input.amount_in == 0 {
        return;
    }

    let clamped_step = input.bin_step.clamp(1, 500);
    let price = get_price_from_bin_id(input.bin_id as i32, clamped_step);
    if price == 0 {
        return;
    }

    // Core swap
    let (amount_out, amount_consumed) = compute_swap_amount(
        input.amount_in,
        input.liquidity_x,
        input.liquidity_y,
        price,
        input.swap_x_to_y,
    );

    // INVARIANT 1: Can't consume more than input
    assert!(
        amount_consumed <= input.amount_in,
        "Consumed {} > input {}",
        amount_consumed, input.amount_in
    );

    // INVARIANT 2: Can't output more than available liquidity
    if input.swap_x_to_y {
        assert!(
            amount_out <= input.liquidity_y,
            "Output {} > liquidity_y {}",
            amount_out, input.liquidity_y
        );
    } else {
        assert!(
            amount_out <= input.liquidity_x,
            "Output {} > liquidity_x {}",
            amount_out, input.liquidity_x
        );
    }

    // INVARIANT 3: Fee can't exceed amount consumed
    let clamped_fee = input.fee_bps.min(10000);
    let fee = compute_fee(amount_consumed, clamped_fee);
    assert!(
        fee <= amount_consumed,
        "Fee {} > consumed {} at fee_bps={}",
        fee, amount_consumed, clamped_fee
    );

    // INVARIANT 4: Net amount after fee ≤ consumed
    let net = amount_consumed.saturating_sub(fee);
    assert!(net <= amount_consumed);

    // INVARIANT 5: Swap roundtrip should lose value (fees + slippage)
    // Swap X→Y, then swap the output Y→X — should get back ≤ original
    if input.swap_x_to_y && amount_out > 0 {
        let (roundtrip_out, _) = compute_swap_amount(
            amount_out,
            input.liquidity_x,
            input.liquidity_y,
            price,
            false, // reverse direction
        );
        // Roundtrip output should be ≤ original input (no free money)
        assert!(
            roundtrip_out <= input.amount_in,
            "Roundtrip arbitrage! in={}, out={}, roundtrip_back={}",
            input.amount_in, amount_out, roundtrip_out
        );
    }
});
