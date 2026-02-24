use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::errors::MnmError;
use crate::math::{bitmap, fee_math};
use crate::state::{BinArray, PoolState, Position, TickMap, BINS_PER_ARRAY, MAX_BINS_PER_POSITION};
use crate::token_utils;

/// Accounts required for the permissionless crank_shift instruction.
#[derive(Accounts)]
pub struct CrankShift<'info> {
    /// The pool — mutable for signer seeds on vault transfer.
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    /// The position to shift (must have shift_mode != 0).
    #[account(
        mut,
        has_one = pool,
    )]
    pub position: AccountLoader<'info, Position>,

    /// BinArray containing the position's CURRENT bins (source).
    #[account(
        mut,
        has_one = pool,
    )]
    pub bin_array_src: AccountLoader<'info, BinArray>,

    /// BinArray for the SHIFTED bins (destination). May equal bin_array_src.
    #[account(
        mut,
        has_one = pool,
    )]
    pub bin_array_dst: AccountLoader<'info, BinArray>,

    /// Tick map for active-bit updates.
    #[account(
        mut,
        has_one = pool,
    )]
    pub tick_map: AccountLoader<'info, TickMap>,

    /// Token Y mint (for cranker reward transfer).
    pub token_mint_y: Box<InterfaceAccount<'info, Mint>>,

    /// Pool's token Y vault (reward paid from here).
    #[account(
        mut,
        constraint = token_vault_y.key() == pool.load()?.token_vault_y,
    )]
    pub token_vault_y: Box<InterfaceAccount<'info, TokenAccount>>,

    /// Cranker's token Y account to receive reward.
    #[account(
        mut,
        constraint = cranker_token_y.owner == cranker.key() @ MnmError::Unauthorized,
    )]
    pub cranker_token_y: Box<InterfaceAccount<'info, TokenAccount>>,

    /// Token program for Y transfers.
    pub token_program_y: Interface<'info, TokenInterface>,

    /// Anyone can crank — permissionless. Earns reward from LP fees.
    pub cranker: Signer<'info>,
}

/// Distribution-preserving crank shift.
///
/// Removes all liquidity from the position's current bins and re-deposits
/// it at shifted bins using the stored distribution_weights, preserving
/// the original deposit shape. Fees are settled before any movement.
pub fn handler(ctx: Context<CrankShift>) -> Result<()> {
    let pool = ctx.accounts.pool.load()?;
    let mut position = ctx.accounts.position.load_mut()?;

    // ── 1. Validate ──
    require!(pool.is_paused == 0, MnmError::PoolPaused);
    require!(pool.shift_enabled != 0, MnmError::ShiftNotEnabled);
    require!(
        position.shift_mode != 0,
        MnmError::InvalidShiftMode
    );

    // Require v2 position (has distribution_weights)
    // Check: if all weights are zero, position hasn't been migrated / is legacy
    let has_weights = position.distribution_weights.iter().any(|&w| w > 0);
    require!(has_weights, MnmError::InvalidAccountSize);

    // ── 2. Compute drift ──
    let drift = pool.active_bin_id - position.center_bin_id;
    if drift == 0 {
        return Ok(());
    }

    // Direction enforcement
    match position.shift_mode {
        1 => {
            if drift < 0 {
                return Ok(()); // Right-only, price moved left — no-op
            }
        }
        2 => {
            if drift > 0 {
                return Ok(()); // Left-only, price moved right — no-op
            }
        }
        3 => {} // Both directions
        _ => return err!(MnmError::InvalidShiftMode),
    }

    // Clamp drift to max_shift_bins
    let max_shift = pool.max_shift_bins as i32;
    let clamped_drift = if max_shift > 0 {
        drift.clamp(-max_shift, max_shift)
    } else {
        drift
    };

    // Cooldown check
    if pool.shift_cooldown_slots > 0 {
        let clock = Clock::get()?;
        require!(
            clock.slot >= pool.last_shift_slot.saturating_add(pool.shift_cooldown_slots),
            MnmError::ShiftCooldownActive
        );
    }

    let pool_active_bin = pool.active_bin_id;
    drop(pool); // Release read lock

    let mut bin_array_src = ctx.accounts.bin_array_src.load_mut()?;
    let mut bin_array_dst = ctx.accounts.bin_array_dst.load_mut()?;
    let mut tick_map = ctx.accounts.tick_map.load_mut()?;

    let src_array_index = bin_array_src.index;
    let dst_array_index = bin_array_dst.index;

    // ── 3. Settle ALL pending fees ──
    let old_lower = position.lower_bin_id;
    let old_upper = position.upper_bin_id;
    let width = ((old_upper - old_lower + 1) as usize).min(MAX_BINS_PER_POSITION);

    for i in 0..width {
        let shares = position.shares_per_bin[i];
        if shares == 0 {
            continue;
        }

        let bin_id = old_lower + i as i32;
        let expected_arr = bin_id.div_euclid(BINS_PER_ARRAY as i32);
        let inner = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;

        // Read fee growth from the correct array
        let (fee_gx, fee_gy) = if expected_arr == src_array_index {
            (
                bin_array_src.bins[inner].fee_growth_x,
                bin_array_src.bins[inner].fee_growth_y,
            )
        } else if expected_arr == dst_array_index {
            (
                bin_array_dst.bins[inner].fee_growth_x,
                bin_array_dst.bins[inner].fee_growth_y,
            )
        } else {
            // Bin is in an array we don't have — skip fee settlement for this bin.
            // This is safe: fees remain unclaimed and can be settled on next claim_fees.
            continue;
        };

        let fees_x = fee_math::compute_fees_owed(
            fee_gx,
            position.fee_checkpoint_x[i],
            shares,
        );
        let fees_y = fee_math::compute_fees_owed(
            fee_gy,
            position.fee_checkpoint_y[i],
            shares,
        );
        position.fees_owed_x = position.fees_owed_x.saturating_add(fees_x);
        position.fees_owed_y = position.fees_owed_y.saturating_add(fees_y);
    }

    // ── 4. Remove all liquidity from current bins ──
    let mut total_liquidity_x: u64 = 0;
    let mut total_liquidity_y: u64 = 0;

    for i in 0..width {
        let shares = position.shares_per_bin[i];
        if shares == 0 {
            continue;
        }

        let bin_id = old_lower + i as i32;
        let expected_arr = bin_id.div_euclid(BINS_PER_ARRAY as i32);
        let inner = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;

        // Must be in src array for removal
        require!(
            expected_arr == src_array_index,
            MnmError::InvalidBinArrayIndex
        );

        let bin = &mut bin_array_src.bins[inner];

        // Proportional withdrawal
        let withdraw_x = if bin.total_shares > 0 {
            ((bin.liquidity_x as u128 * shares as u128) / bin.total_shares as u128) as u64
        } else {
            0
        };
        let withdraw_y = if bin.total_shares > 0 {
            ((bin.liquidity_y as u128 * shares as u128) / bin.total_shares as u128) as u64
        } else {
            0
        };

        bin.liquidity_x = bin.liquidity_x.saturating_sub(withdraw_x);
        bin.liquidity_y = bin.liquidity_y.saturating_sub(withdraw_y);
        bin.shift_liquidity_x = bin.shift_liquidity_x.saturating_sub(withdraw_x);
        bin.shift_liquidity_y = bin.shift_liquidity_y.saturating_sub(withdraw_y);
        bin.total_shares = bin.total_shares.saturating_sub(shares);

        // Clear active bits if bin is now empty
        if bin.liquidity_x == 0 && bin.liquidity_y == 0 {
            bitmap::clear_bit_u64(&mut bin_array_src.active_bins, inner as u32);
            let bit_index = bin_id.rem_euclid(896) as u32;
            bitmap::clear_bit(&mut tick_map.bitmap, bit_index);
        }

        total_liquidity_x += withdraw_x;
        total_liquidity_y += withdraw_y;

        // Clear position slot
        position.liquidity_x[i] = 0;
        position.liquidity_y[i] = 0;
        position.shares_per_bin[i] = 0;
        position.fee_checkpoint_x[i] = 0;
        position.fee_checkpoint_y[i] = 0;
    }

    // ── 5. Redeposit using distribution_weights at new center ──
    let new_center = position.center_bin_id + clamped_drift;
    let total_value = total_liquidity_x.saturating_add(total_liquidity_y);

    if total_value == 0 {
        // Nothing to shift — position was already empty
        position.center_bin_id = new_center;
        return Ok(());
    }

    // Find weight range to determine new bin boundaries
    let weight_center = MAX_BINS_PER_POSITION / 2; // index 32

    let first_weight_idx = position
        .distribution_weights
        .iter()
        .position(|&w| w > 0)
        .unwrap_or(0);
    let last_weight_idx = position
        .distribution_weights
        .iter()
        .rposition(|&w| w > 0)
        .unwrap_or(0);

    let new_lower = new_center + (first_weight_idx as i32 - weight_center as i32);
    let new_upper = new_center + (last_weight_idx as i32 - weight_center as i32);

    // Validate all destination bins are in bin_array_dst
    let dst_lo = new_lower.div_euclid(BINS_PER_ARRAY as i32);
    let dst_hi = new_upper.div_euclid(BINS_PER_ARRAY as i32);
    require!(
        dst_lo == dst_array_index && dst_hi == dst_array_index,
        MnmError::InvalidBinArray
    );

    // Update position bounds
    position.lower_bin_id = new_lower;
    position.upper_bin_id = new_upper;

    let mut _deposited_x: u64 = 0;
    let mut _deposited_y: u64 = 0;

    for i in 0..MAX_BINS_PER_POSITION {
        let weight = position.distribution_weights[i];
        if weight == 0 {
            continue;
        }

        let bin_id = new_center + (i as i32 - weight_center as i32);
        let pos_idx = (bin_id - new_lower) as usize;
        if pos_idx >= MAX_BINS_PER_POSITION {
            continue;
        }

        let bin_value = ((total_value as u128) * (weight as u128) / 10_000u128) as u64;

        // X/Y split based on position relative to active bin
        let (add_x, add_y) = if bin_id > pool_active_bin {
            (bin_value, 0u64)
        } else if bin_id < pool_active_bin {
            (0u64, bin_value)
        } else {
            // Active bin: split proportionally to existing composition
            let inner = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;
            let dst_bin = &bin_array_dst.bins[inner];
            let existing_total = dst_bin.liquidity_x.saturating_add(dst_bin.liquidity_y);
            if existing_total > 0 {
                let x_share = ((bin_value as u128) * (dst_bin.liquidity_x as u128)
                    / existing_total as u128) as u64;
                (x_share, bin_value.saturating_sub(x_share))
            } else {
                (bin_value / 2, bin_value - bin_value / 2)
            }
        };

        let inner = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;

        let shares = add_x.saturating_add(add_y);

        // Update bin liquidity
        {
            let dst_bin = &mut bin_array_dst.bins[inner];
            dst_bin.liquidity_x = dst_bin
                .liquidity_x
                .checked_add(add_x)
                .ok_or(MnmError::MathOverflow)?;
            dst_bin.liquidity_y = dst_bin
                .liquidity_y
                .checked_add(add_y)
                .ok_or(MnmError::MathOverflow)?;
            dst_bin.shift_liquidity_x = dst_bin.shift_liquidity_x.saturating_add(add_x);
            dst_bin.shift_liquidity_y = dst_bin.shift_liquidity_y.saturating_add(add_y);
            dst_bin.total_shares = dst_bin
                .total_shares
                .checked_add(shares)
                .ok_or(MnmError::MathOverflow)?;
        }

        // Set active bits
        bitmap::set_bit_u64(&mut bin_array_dst.active_bins, inner as u32);
        let bit_index = bin_id.rem_euclid(896) as u32;
        bitmap::set_bit(&mut tick_map.bitmap, bit_index);

        // Read fee checkpoints from destination bin (immutable borrow)
        let fee_gx = bin_array_dst.bins[inner].fee_growth_x;
        let fee_gy = bin_array_dst.bins[inner].fee_growth_y;

        // Update position
        position.liquidity_x[pos_idx] = add_x;
        position.liquidity_y[pos_idx] = add_y;
        position.shares_per_bin[pos_idx] = shares;
        position.fee_checkpoint_x[pos_idx] = fee_gx;
        position.fee_checkpoint_y[pos_idx] = fee_gy;

        _deposited_x += add_x;
        _deposited_y += add_y;
    }

    // ── 6. Rounding dust stays in pool as implicit donation (safe: ≤63 lamports per token) ──

    // ── 7. Update position center ──
    position.center_bin_id = new_center;

    // ── 8. Pay cranker reward from position's earned fees ──
    let pool = ctx.accounts.pool.load()?;
    let crank_reward = pool.crank_reward_y;
    let mint_x = pool.token_mint_x;
    let mint_y = pool.token_mint_y;
    let pool_bin_step = pool.bin_step;
    let pool_bump = pool.bump;
    let reward_paid = if crank_reward > 0 && position.fees_owed_y >= crank_reward {
        // Deduct reward from position's earned fees
        position.fees_owed_y = position.fees_owed_y.saturating_sub(crank_reward);
        crank_reward
    } else {
        0 // Not enough fees earned — shift still happens, just no reward
    };
    drop(pool);

    // Capture keys before dropping
    let pool_key = ctx.accounts.pool.key();
    let position_key = ctx.accounts.position.key();
    let cranker_key = ctx.accounts.cranker.key();
    let old_center = new_center - clamped_drift;

    drop(position);
    drop(bin_array_src);
    drop(bin_array_dst);
    drop(tick_map);

    // Transfer reward from vault to cranker (if any)
    if reward_paid > 0 {
        let decimals_y = ctx.accounts.token_mint_y.decimals;
        let signer_seeds: &[&[u8]] = &[
            b"pool",
            mint_x.as_ref(),
            mint_y.as_ref(),
            &pool_bin_step.to_le_bytes(),
            &[pool_bump],
        ];

        token_utils::transfer_from_vault(
            &ctx.accounts.token_program_y.to_account_info(),
            &ctx.accounts.token_vault_y.to_account_info(),
            &ctx.accounts.cranker_token_y.to_account_info(),
            &ctx.accounts.token_mint_y.to_account_info(),
            &ctx.accounts.pool.to_account_info(),
            reward_paid,
            decimals_y,
            signer_seeds,
        )?;
    }

    // ── 9. Emit event ──
    emit!(CrankShifted {
        pool: pool_key,
        position: position_key,
        cranker: cranker_key,
        old_center,
        new_center,
        drift: clamped_drift,
        liquidity_moved_x: total_liquidity_x,
        liquidity_moved_y: total_liquidity_y,
        reward_paid,
    });

    Ok(())
}

/// Emitted when a position is successfully crank-shifted.
#[event]
pub struct CrankShifted {
    pub pool: Pubkey,
    pub position: Pubkey,
    pub cranker: Pubkey,
    pub old_center: i32,
    pub new_center: i32,
    pub drift: i32,
    pub liquidity_moved_x: u64,
    pub liquidity_moved_y: u64,
    /// Reward paid to cranker in token Y (0 if insufficient fees)
    pub reward_paid: u64,
}
