use anchor_lang::prelude::*;

use crate::errors::MnmError;
use crate::state::{BinArray, BINS_PER_ARRAY, PoolState, Position, MAX_BINS_PER_POSITION};

#[derive(Accounts)]
#[instruction(mode: u8)]
pub struct SetShiftMode<'info> {
    pub pool: AccountLoader<'info, PoolState>,

    #[account(
        mut,
        has_one = pool,
        has_one = owner,
    )]
    pub position: AccountLoader<'info, Position>,

    #[account(
        mut,
        has_one = pool,
    )]
    pub bin_array: AccountLoader<'info, BinArray>,

    pub owner: Signer<'info>,
}

pub fn handler(ctx: Context<SetShiftMode>, mode: u8) -> Result<()> {
    require!(mode <= 3, MnmError::InvalidShiftMode);

    let pool = ctx.accounts.pool.load()?;
    require!(pool.shift_enabled != 0, MnmError::ShiftNotEnabled);
    drop(pool);

    let mut position = ctx.accounts.position.load_mut()?;
    let old_mode = position.shift_mode;

    if old_mode == mode {
        return Ok(());
    }

    let mut bin_array = ctx.accounts.bin_array.load_mut()?;

    // Validate bin_array covers this position's bins
    let expected_array_index = position.lower_bin_id.div_euclid(BINS_PER_ARRAY as i32);
    require!(
        bin_array.index == expected_array_index,
        MnmError::InvalidBinArray
    );

    let was_shift = old_mode != 0;
    let is_shift = mode != 0;

    if was_shift != is_shift {
        // Transitioning between static and shift mode -- update bin shift_liquidity
        let lower = position.lower_bin_id;
        let upper = position.upper_bin_id;
        let array_base = bin_array.index * BINS_PER_ARRAY as i32;

        for bin_id in lower..=upper {
            let inner = (bin_id - array_base) as usize;
            if inner >= BINS_PER_ARRAY {
                continue;
            }

            let slot_idx = (bin_id - lower) as usize;
            if slot_idx >= MAX_BINS_PER_POSITION {
                continue;
            }

            let liq_x = position.liquidity_x[slot_idx];
            let liq_y = position.liquidity_y[slot_idx];
            if liq_x == 0 && liq_y == 0 {
                continue;
            }

            let bin = &mut bin_array.bins[inner];

            // Exact position contribution — no estimation needed
            let contrib_x = liq_x;
            let contrib_y = liq_y;

            if is_shift {
                // Static -> Shift: add this position's liquidity to shift tracking
                bin.shift_liquidity_x = bin.shift_liquidity_x.saturating_add(contrib_x);
                bin.shift_liquidity_y = bin.shift_liquidity_y.saturating_add(contrib_y);
            } else {
                // Shift -> Static: remove this position's liquidity from shift tracking
                bin.shift_liquidity_x = bin.shift_liquidity_x.saturating_sub(contrib_x);
                bin.shift_liquidity_y = bin.shift_liquidity_y.saturating_sub(contrib_y);
            }
        }
    }

    position.shift_mode = mode;

    // Capture keys before dropping borrows
    let pool_key = ctx.accounts.pool.key();
    let position_key = ctx.accounts.position.key();

    drop(position);
    drop(bin_array);

    emit!(ShiftModeChanged {
        pool: pool_key,
        position: position_key,
        old_mode,
        new_mode: mode,
    });

    Ok(())
}

#[event]
pub struct ShiftModeChanged {
    pub pool: Pubkey,
    pub position: Pubkey,
    pub old_mode: u8,
    pub new_mode: u8,
}
