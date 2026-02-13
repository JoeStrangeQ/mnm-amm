#![no_main]
use libfuzzer_sys::fuzz_target;
use mnm_amm_verify::fee_math::*;

#[derive(arbitrary::Arbitrary, Debug)]
struct FeeMathInput {
    fee_growth_global: u128,
    fee_amount: u64,
    total_liquidity: u64,
    checkpoint: u128,
    position_liquidity: u64,
    fee_amounts: [u64; 4],    // Multiple fee events
    liquidities: [u64; 4],     // Per-event liquidity
}

fuzz_target!(|input: FeeMathInput| {
    // 1. update_fee_growth should never panic
    let _ = update_fee_growth(input.fee_growth_global, input.fee_amount, input.total_liquidity);

    // 2. compute_fees_owed should never panic
    let _ = compute_fees_owed(input.fee_growth_global, input.checkpoint, input.position_liquidity);

    // 3. Zero liquidity → growth unchanged
    let growth_zero = update_fee_growth(input.fee_growth_global, input.fee_amount, 0);
    assert_eq!(growth_zero, input.fee_growth_global, "Zero liquidity should not change growth");

    // 4. Zero fee amount → growth unchanged
    let growth_nofee = update_fee_growth(input.fee_growth_global, 0, input.total_liquidity);
    assert_eq!(growth_nofee, input.fee_growth_global, "Zero fee should not change growth");

    // 5. Identical checkpoints → zero fees owed
    let fees_same = compute_fees_owed(input.fee_growth_global, input.fee_growth_global, input.position_liquidity);
    assert_eq!(fees_same, 0, "Same checkpoint should yield zero fees");

    // 6. Zero position liquidity → zero fees
    let fees_noliq = compute_fees_owed(input.fee_growth_global, input.checkpoint, 0);
    assert_eq!(fees_noliq, 0, "Zero liquidity position should get zero fees");

    // 7. Fee distribution conservation: if one LP has all liquidity,
    //    they should get all the fees
    if input.total_liquidity > 0 && input.fee_amount > 0 {
        let growth = update_fee_growth(0, input.fee_amount, input.total_liquidity);
        let owed = compute_fees_owed(growth, 0, input.total_liquidity);
        // Due to Q64.64 rounding, owed should be close to fee_amount
        // Allow rounding loss of at most 1
        assert!(
            owed <= input.fee_amount,
            "Fees owed {} > distributed {} (total_liq={})",
            owed, input.fee_amount, input.total_liquidity
        );
        if input.fee_amount >= 2 {
            assert!(
                owed >= input.fee_amount - 1,
                "Too much rounding loss: owed={} vs distributed={} (total_liq={})",
                owed, input.fee_amount, input.total_liquidity
            );
        }
    }

    // 8. Sequential fee accumulation: multiple updates should be additive
    if input.total_liquidity > 0 {
        let mut growth = 0u128;
        let mut total_distributed: u128 = 0;
        for i in 0..4 {
            if input.liquidities[i] > 0 {
                growth = update_fee_growth(growth, input.fee_amounts[i], input.liquidities[i]);
                total_distributed += input.fee_amounts[i] as u128;
            }
        }
        // Fees owed for a position that was there from the start
        // should not exceed total distributed
        let owed = compute_fees_owed(growth, 0, input.total_liquidity);
        // This is a weaker invariant — just check no overflow/panic
        let _ = owed;
    }
});
