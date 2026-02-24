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

    /// The position to shift.
    #[account(
        mut,
        has_one = pool,
    )]
    pub position: AccountLoader<'info, Position>,

    /// BinArray for the position's bins. For same-array shifts (common case),
    /// this is the only bin array needed. For cross-array shifts, pass the
    /// destination array in remaining_accounts[0].
    #[account(
        mut,
        has_one = pool,
    )]
    pub bin_array: AccountLoader<'info, BinArray>,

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
pub fn handler<'info>(ctx: Context<'_, '_, 'info, 'info, CrankShift<'info>>) -> Result<()> {
    let pool = ctx.accounts.pool.load()?;
    let mut position = ctx.accounts.position.load_mut()?;

    // ── 1. Validate ──
    require!(pool.is_paused == 0, MnmError::PoolPaused);

    // Require v2 position (has distribution_weights)
    let has_weights = position.distribution_weights.iter().any(|&w| w > 0);
    require!(has_weights, MnmError::InvalidAccountSize);

    // ── 2. Compute drift ──
    let drift = pool.active_bin_id - position.center_bin_id;
    if drift == 0 {
        return Ok(());
    }

    // Static positions should never be cranked
    require!(position.shift_mode != 0, MnmError::Unauthorized);

    // Direction filter
    if position.shift_mode == 1 && drift < 0 {
        return Ok(()); // right only
    }
    if position.shift_mode == 2 && drift > 0 {
        return Ok(()); // left only
    }

    // Multi-bin shift: clamp to pool's max_shift_bins
    let max_shift = pool.max_shift_bins.max(1) as i32;
    let clamped_drift = drift.clamp(-max_shift, max_shift);

    let pool_active_bin = pool.active_bin_id;
    drop(pool); // Release read lock

    let mut bin_array = ctx.accounts.bin_array.load_mut()?;
    let mut tick_map = ctx.accounts.tick_map.load_mut()?;

    let array_index = bin_array.index;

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

        // All bins must be in the provided bin_array
        require!(expected_arr == array_index, MnmError::InvalidBinArrayIndex);
        let fee_gx = bin_array.bins[inner].fee_growth_x;
        let fee_gy = bin_array.bins[inner].fee_growth_y;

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
            expected_arr == array_index,
            MnmError::InvalidBinArrayIndex
        );

        let bin = &mut bin_array.bins[inner];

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
            bitmap::clear_bit_u64(&mut bin_array.active_bins, inner as u32);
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
    // CRITICAL: X and Y are tracked separately to preserve token conservation.
    // Never mix X+Y into a combined value — they have different prices.
    let new_center = position.center_bin_id + clamped_drift;

    if total_liquidity_x == 0 && total_liquidity_y == 0 {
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

    // Determine if we need a second (destination) bin array
    let dst_lo_idx = new_lower.div_euclid(BINS_PER_ARRAY as i32);
    let dst_hi_idx = new_upper.div_euclid(BINS_PER_ARRAY as i32);
    let needs_cross_array = dst_lo_idx != array_index || dst_hi_idx != array_index;

    // Determine the destination array index (the one that differs from source)
    let dst_array_index = if dst_lo_idx != array_index {
        dst_lo_idx
    } else {
        dst_hi_idx
    };

    // If cross-array, load destination from remaining_accounts[0]
    // For same-array shifts, validate all bins fit in the source array
    if needs_cross_array {
        require!(
            ctx.remaining_accounts.len() >= 1,
            MnmError::InvalidBinArray
        );
    } else {
        require!(
            dst_lo_idx == array_index && dst_hi_idx == array_index,
            MnmError::InvalidBinArray
        );
    }

    // Update position bounds
    position.lower_bin_id = new_lower;
    position.upper_bin_id = new_upper;

    // Compute weight sums for X-eligible and Y-eligible bins separately.
    // In a DLMM: bins > active hold X only, bins < active hold Y only,
    // active bin holds both. We distribute each token only to its eligible bins.
    let mut weight_sum_x: u64 = 0; // weights for bins >= active (can hold X)
    let mut weight_sum_y: u64 = 0; // weights for bins <= active (can hold Y)

    for i in 0..MAX_BINS_PER_POSITION {
        let weight = position.distribution_weights[i] as u64;
        if weight == 0 {
            continue;
        }
        let bin_id = new_center + (i as i32 - weight_center as i32);
        if bin_id >= pool_active_bin {
            weight_sum_x += weight;
        }
        if bin_id <= pool_active_bin {
            weight_sum_y += weight;
        }
    }

    let mut deposited_x: u64 = 0;
    let mut deposited_y: u64 = 0;

    // Helper: deposit into bins. For cross-array, we need to handle two arrays.
    // We process same-array bins first (using bin_array), then cross-array bins.
    // To avoid borrow issues, we collect cross-array deposits and apply after.
    struct BinDeposit {
        pos_idx: usize,
        inner: usize,
        add_x: u64,
        add_y: u64,
        shares: u64,
        bin_id: i32,
    }

    let mut same_array_deposits: Vec<BinDeposit> = Vec::new();
    let mut cross_array_deposits: Vec<BinDeposit> = Vec::new();

    for i in 0..MAX_BINS_PER_POSITION {
        let weight = position.distribution_weights[i] as u64;
        if weight == 0 {
            continue;
        }

        let bin_id = new_center + (i as i32 - weight_center as i32);
        let pos_idx = (bin_id - new_lower) as usize;
        if pos_idx >= MAX_BINS_PER_POSITION {
            continue;
        }

        let add_x = if bin_id >= pool_active_bin && weight_sum_x > 0 {
            ((total_liquidity_x as u128) * (weight as u128) / (weight_sum_x as u128)) as u64
        } else {
            0
        };
        let add_y = if bin_id <= pool_active_bin && weight_sum_y > 0 {
            ((total_liquidity_y as u128) * (weight as u128) / (weight_sum_y as u128)) as u64
        } else {
            0
        };

        let inner = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;
        let shares = add_x.saturating_add(add_y);
        let bin_arr_idx = bin_id.div_euclid(BINS_PER_ARRAY as i32);

        let deposit = BinDeposit { pos_idx, inner, add_x, add_y, shares, bin_id };

        if bin_arr_idx == array_index {
            same_array_deposits.push(deposit);
        } else {
            cross_array_deposits.push(deposit);
        }

        deposited_x += add_x;
        deposited_y += add_y;
    }

    // Apply same-array deposits
    for dep in &same_array_deposits {
        {
            let dst_bin = &mut bin_array.bins[dep.inner];
            dst_bin.liquidity_x = dst_bin.liquidity_x.checked_add(dep.add_x).ok_or(MnmError::MathOverflow)?;
            dst_bin.liquidity_y = dst_bin.liquidity_y.checked_add(dep.add_y).ok_or(MnmError::MathOverflow)?;
            dst_bin.shift_liquidity_x = dst_bin.shift_liquidity_x.saturating_add(dep.add_x);
            dst_bin.shift_liquidity_y = dst_bin.shift_liquidity_y.saturating_add(dep.add_y);
            dst_bin.total_shares = dst_bin.total_shares.checked_add(dep.shares).ok_or(MnmError::MathOverflow)?;
        }
        bitmap::set_bit_u64(&mut bin_array.active_bins, dep.inner as u32);
        let bit_index = dep.bin_id.rem_euclid(896) as u32;
        bitmap::set_bit(&mut tick_map.bitmap, bit_index);

        let fee_gx = bin_array.bins[dep.inner].fee_growth_x;
        let fee_gy = bin_array.bins[dep.inner].fee_growth_y;
        position.liquidity_x[dep.pos_idx] = dep.add_x;
        position.liquidity_y[dep.pos_idx] = dep.add_y;
        position.shares_per_bin[dep.pos_idx] = dep.shares;
        position.fee_checkpoint_x[dep.pos_idx] = fee_gx;
        position.fee_checkpoint_y[dep.pos_idx] = fee_gy;
    }

    // Apply cross-array deposits (if any)
    if !cross_array_deposits.is_empty() {
        let dst_account = &ctx.remaining_accounts[0];
        let dst_loader: AccountLoader<BinArray> = AccountLoader::try_from(dst_account)?;
        let dst_ba = dst_loader.load()?;
        require!(dst_ba.pool == ctx.accounts.pool.key(), MnmError::InvalidBinArray);
        require!(dst_ba.index == dst_array_index, MnmError::InvalidBinArrayIndex);
        drop(dst_ba);

        let mut dst_ba = dst_loader.load_mut()?;
        for dep in &cross_array_deposits {
            {
                let dst_bin = &mut dst_ba.bins[dep.inner];
                dst_bin.liquidity_x = dst_bin.liquidity_x.checked_add(dep.add_x).ok_or(MnmError::MathOverflow)?;
                dst_bin.liquidity_y = dst_bin.liquidity_y.checked_add(dep.add_y).ok_or(MnmError::MathOverflow)?;
                dst_bin.shift_liquidity_x = dst_bin.shift_liquidity_x.saturating_add(dep.add_x);
                dst_bin.shift_liquidity_y = dst_bin.shift_liquidity_y.saturating_add(dep.add_y);
                dst_bin.total_shares = dst_bin.total_shares.checked_add(dep.shares).ok_or(MnmError::MathOverflow)?;
            }
            bitmap::set_bit_u64(&mut dst_ba.active_bins, dep.inner as u32);
            let bit_index = dep.bin_id.rem_euclid(896) as u32;
            bitmap::set_bit(&mut tick_map.bitmap, bit_index);

            let fee_gx = dst_ba.bins[dep.inner].fee_growth_x;
            let fee_gy = dst_ba.bins[dep.inner].fee_growth_y;
            position.liquidity_x[dep.pos_idx] = dep.add_x;
            position.liquidity_y[dep.pos_idx] = dep.add_y;
            position.shares_per_bin[dep.pos_idx] = dep.shares;
            position.fee_checkpoint_x[dep.pos_idx] = fee_gx;
            position.fee_checkpoint_y[dep.pos_idx] = fee_gy;
        }
    }

    // ── 6. Token conservation: deposited ≤ withdrawn (rounding dust stays in pool) ──
    // This is guaranteed by integer division truncation. Assert for safety.
    require!(deposited_x <= total_liquidity_x, MnmError::MathOverflow);
    require!(deposited_y <= total_liquidity_y, MnmError::MathOverflow);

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
    drop(bin_array);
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
        liquidity_moved_x: deposited_x,
        liquidity_moved_y: deposited_y,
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
