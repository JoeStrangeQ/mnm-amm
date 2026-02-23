use anchor_lang::prelude::*;

use crate::errors::MnmError;
use crate::state::{BinArray, PoolState, Position, BINS_PER_ARRAY, MAX_BINS_PER_POSITION};

/// Accounts required to set or change the shift mode for a position.
#[derive(Accounts)]
#[instruction(mode: u8)]
pub struct SetShiftMode<'info> {
    /// The pool this position belongs to.
    pub pool: AccountLoader<'info, PoolState>,

    /// The position whose shift mode is being changed.
    #[account(
        mut,
        has_one = pool,
        has_one = owner,
    )]
    pub position: AccountLoader<'info, Position>,

    /// The bin array covering this position's bins (for updating shift liquidity).
    #[account(
        mut,
        has_one = pool,
    )]
    pub bin_array: AccountLoader<'info, BinArray>,

    /// The position owner changing the shift mode.
    pub owner: Signer<'info>,
}

/// Set or change the shift mode for a position (0=static, 1=right, 2=left, 3=both).
pub fn handler(ctx: Context<SetShiftMode>, mode: u8) -> Result<()> {
    require!(mode <= 3, MnmError::InvalidShiftMode);

    // No pool-level gate — any position owner can toggle shift mode freely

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

/// Emitted when a position's shift mode is changed.
#[event]
pub struct ShiftModeChanged {
    /// The pool this position belongs to.
    pub pool: Pubkey,
    /// The position whose shift mode was changed.
    pub position: Pubkey,
    /// The previous shift mode value.
    pub old_mode: u8,
    /// The new shift mode value (0=static, 1=right, 2=left, 3=both).
    pub new_mode: u8,
}
