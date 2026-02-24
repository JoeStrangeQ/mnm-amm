use anchor_lang::prelude::*;

use crate::errors::MnmError;
use crate::state::{BinArray, PoolState, Position, BINS_PER_ARRAY, MAX_BINS_PER_POSITION};

/// Old position account size (discriminator + 3168 struct bytes).
const OLD_POSITION_SIZE: usize = 8 + 3168;
/// New position account size (discriminator + 3816 struct bytes).
const NEW_POSITION_SIZE: usize = 8 + 3816;

/// Accounts required to migrate a position to v2 layout.
#[derive(Accounts)]
pub struct MigratePositionV2<'info> {
    /// The pool this position belongs to (read active_bin_id for center).
    pub pool: AccountLoader<'info, PoolState>,

    /// The position to migrate. Realloc from 3176 to 3824 bytes.
    #[account(
        mut,
        has_one = pool,
        has_one = owner,
        realloc = NEW_POSITION_SIZE,
        realloc::payer = owner,
        realloc::zero = true,
    )]
    pub position: AccountLoader<'info, Position>,

    /// Bin array covering this position's bins (for reading current liquidity).
    #[account(has_one = pool)]
    pub bin_array: AccountLoader<'info, BinArray>,

    /// Position owner pays for additional rent.
    #[account(mut)]
    pub owner: Signer<'info>,

    pub system_program: Program<'info, System>,
}

/// Migrate a v1 position (3168 bytes) to v2 (3816 bytes).
///
/// Computes distribution_weights from current liquidity state,
/// sets center_bin_id, and initializes shares_per_bin.
pub fn handler(ctx: Context<MigratePositionV2>) -> Result<()> {
    let pool = ctx.accounts.pool.load()?;
    let mut position = ctx.accounts.position.load_mut()?;
    let bin_array = ctx.accounts.bin_array.load()?;

    // Check not already migrated (weights already set)
    let already_migrated = position.distribution_weights.iter().any(|&w| w > 0);
    require!(!already_migrated, MnmError::AlreadyInitialized);

    let lower = position.lower_bin_id;
    let upper = position.upper_bin_id;
    let width = ((upper - lower + 1) as usize).min(MAX_BINS_PER_POSITION);

    // Compute total value and per-bin values
    let mut total_value: u64 = 0;
    for i in 0..width {
        let val = position.liquidity_x[i].saturating_add(position.liquidity_y[i]);
        total_value = total_value.saturating_add(val);
    }

    if total_value == 0 {
        // Empty position — set center to pool active bin, weights stay zero
        position.center_bin_id = pool.active_bin_id;
        drop(pool);
        drop(position);
        drop(bin_array);

        emit!(PositionMigrated {
            position: ctx.accounts.position.key(),
            owner: ctx.accounts.owner.key(),
            old_size: OLD_POSITION_SIZE as u32,
            new_size: NEW_POSITION_SIZE as u32,
            center_bin_id: 0,
        });
        return Ok(());
    }

    // Initialize shares_per_bin from current liquidity
    for i in 0..width {
        let val = position.liquidity_x[i].saturating_add(position.liquidity_y[i]);
        position.shares_per_bin[i] = val;
    }

    // Compute distribution weights (centered in the weights array at index 32)
    let weight_center = MAX_BINS_PER_POSITION / 2; // 32
    let bin_center = (lower + upper) / 2; // midpoint of current range

    let mut weight_sum: u16 = 0;
    let mut last_nonzero_idx: Option<usize> = None;

    for i in 0..width {
        let val = position.liquidity_x[i].saturating_add(position.liquidity_y[i]);
        if val == 0 {
            continue;
        }

        let bin_id = lower + i as i32;
        let weight_idx = ((bin_id - bin_center) as isize + weight_center as isize) as usize;
        if weight_idx >= MAX_BINS_PER_POSITION {
            continue;
        }

        let w = ((val as u128 * 10_000) / total_value as u128) as u16;
        // Ensure non-zero liquidity gets at least 1 bps
        let w = if w == 0 { 1 } else { w };
        position.distribution_weights[weight_idx] = w;
        weight_sum = weight_sum.saturating_add(w);
        last_nonzero_idx = Some(weight_idx);
    }

    // Fix rounding — adjust last weight to sum exactly to 10000
    if let Some(idx) = last_nonzero_idx {
        if weight_sum < 10000 {
            position.distribution_weights[idx] = position.distribution_weights[idx]
                .saturating_add(10000 - weight_sum);
        } else if weight_sum > 10000 {
            let excess = weight_sum - 10000;
            if position.distribution_weights[idx] > excess {
                position.distribution_weights[idx] -= excess;
            }
        }
    }

    position.center_bin_id = bin_center;

    let center = position.center_bin_id;
    let pos_key = ctx.accounts.position.key();
    let owner_key = ctx.accounts.owner.key();

    drop(pool);
    drop(position);
    drop(bin_array);

    emit!(PositionMigrated {
        position: pos_key,
        owner: owner_key,
        old_size: OLD_POSITION_SIZE as u32,
        new_size: NEW_POSITION_SIZE as u32,
        center_bin_id: center,
    });

    Ok(())
}

/// Emitted when a position is migrated to v2 layout.
#[event]
pub struct PositionMigrated {
    pub position: Pubkey,
    pub owner: Pubkey,
    pub old_size: u32,
    pub new_size: u32,
    pub center_bin_id: i32,
}
