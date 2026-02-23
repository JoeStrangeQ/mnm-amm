use anchor_lang::prelude::*;

use crate::errors::MnmError;
use crate::events::LiquidityMoved;
use crate::math::{bitmap, fee_math};
use crate::state::{BinArray, PoolState, Position, TickMap, BINS_PER_ARRAY, MAX_BINS_PER_POSITION};

/// Accounts required to move liquidity between bins within a position.
#[derive(Accounts)]
pub struct MoveLiquidity<'info> {
    /// The pool containing the bins.
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    /// The tick map tracking active bins (updated on source/dest changes).
    #[account(
        mut,
        has_one = pool,
    )]
    pub tick_map: AccountLoader<'info, TickMap>,

    /// The bin array containing both source and destination bins.
    #[account(mut)]
    pub bin_array: AccountLoader<'info, BinArray>,

    /// The LP's position whose liquidity is being moved.
    #[account(
        mut,
        has_one = pool,
        has_one = owner,
    )]
    pub position: AccountLoader<'info, Position>,

    /// The position owner initiating the move.
    pub owner: Signer<'info>,
}

/// Move liquidity between bins within a position (the dynamic shifting engine).
pub fn handler(
    ctx: Context<MoveLiquidity>,
    source_bins: Vec<i32>,
    dest_bins: Vec<i32>,
    amounts: Vec<u64>,
) -> Result<()> {
    require!(
        source_bins.len() == dest_bins.len() && dest_bins.len() == amounts.len(),
        MnmError::MismatchedBinCounts
    );
    require!(!source_bins.is_empty(), MnmError::EmptyPosition);
    require!(source_bins.len() <= 10, MnmError::MaxBinsExceeded);

    let pool_key = ctx.accounts.pool.key();
    let pool = ctx.accounts.pool.load_mut()?;
    require!(pool.is_paused == 0, MnmError::PoolPaused);

    // Enforce shift cooldown — reject if cooldown is active
    let shift_cooldown = pool.shift_cooldown_slots;
    if shift_cooldown > 0 {
        let clock = Clock::get()?;
        require!(
            clock.slot >= pool.last_shift_slot.saturating_add(shift_cooldown),
            MnmError::ShiftCooldownActive
        );
    }
    drop(pool);

    let mut tick_map = ctx.accounts.tick_map.load_mut()?;
    let mut bin_array = ctx.accounts.bin_array.load_mut()?;
    require!(bin_array.pool == pool_key, MnmError::InvalidBinArrayIndex);

    let mut position = ctx.accounts.position.load_mut()?;
    let array_index = bin_array.index;

    for i in 0..source_bins.len() {
        let src_bin_id = source_bins[i];
        let dst_bin_id = dest_bins[i];
        let amount = amounts[i];

        // Validate both bins are in this bin_array
        let src_expected = src_bin_id.div_euclid(BINS_PER_ARRAY as i32);
        let dst_expected = dst_bin_id.div_euclid(BINS_PER_ARRAY as i32);
        require!(src_expected == array_index, MnmError::InvalidBinArrayIndex);
        require!(dst_expected == array_index, MnmError::InvalidBinArrayIndex);

        let src_inner = src_bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;
        let dst_inner = dst_bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;

        // Validate position indices
        let src_pos_idx = (src_bin_id - position.lower_bin_id) as usize;
        require!(
            src_pos_idx < MAX_BINS_PER_POSITION,
            MnmError::BinIndexOutOfRange
        );
        let src_liq_x = position.liquidity_x[src_pos_idx];
        let src_liq_y = position.liquidity_y[src_pos_idx];
        let src_total_shares = src_liq_x.saturating_add(src_liq_y);
        require!(src_total_shares >= amount, MnmError::InsufficientLiquidity);

        require!(
            dst_bin_id >= position.lower_bin_id,
            MnmError::BinIndexOutOfRange
        );
        let dst_pos_idx = (dst_bin_id - position.lower_bin_id) as usize;
        require!(
            dst_pos_idx < MAX_BINS_PER_POSITION,
            MnmError::BinIndexOutOfRange
        );

        // H-05: Settle per-bin fees on source bin before modifying liquidity
        if src_total_shares > 0 {
            let fees_x = fee_math::compute_fees_owed(
                bin_array.bins[src_inner].fee_growth_x,
                position.fee_checkpoint_x[src_pos_idx],
                src_total_shares,
            );
            let fees_y = fee_math::compute_fees_owed(
                bin_array.bins[src_inner].fee_growth_y,
                position.fee_checkpoint_y[src_pos_idx],
                src_total_shares,
            );
            position.fees_owed_x = position.fees_owed_x.saturating_add(fees_x);
            position.fees_owed_y = position.fees_owed_y.saturating_add(fees_y);
        }

        // H-05: Settle per-bin fees on destination bin before modifying liquidity
        let dst_total_shares =
            position.liquidity_x[dst_pos_idx].saturating_add(position.liquidity_y[dst_pos_idx]);
        if dst_total_shares > 0 {
            let fees_x = fee_math::compute_fees_owed(
                bin_array.bins[dst_inner].fee_growth_x,
                position.fee_checkpoint_x[dst_pos_idx],
                dst_total_shares,
            );
            let fees_y = fee_math::compute_fees_owed(
                bin_array.bins[dst_inner].fee_growth_y,
                position.fee_checkpoint_y[dst_pos_idx],
                dst_total_shares,
            );
            position.fees_owed_x = position.fees_owed_x.saturating_add(fees_x);
            position.fees_owed_y = position.fees_owed_y.saturating_add(fees_y);
        }

        // Compute proportional amounts to move from this position's deposits
        let move_x = if src_total_shares > 0 {
            ((src_liq_x as u128 * amount as u128) / src_total_shares as u128) as u64
        } else {
            0
        };
        let move_y = if src_total_shares > 0 {
            ((src_liq_y as u128 * amount as u128) / src_total_shares as u128) as u64
        } else {
            0
        };

        // Calculate proportional shift liquidity to move (before modifying source bin liquidity)
        let shift_move_x = if bin_array.bins[src_inner].liquidity_x > 0 {
            (move_x as u128)
                .checked_mul(bin_array.bins[src_inner].shift_liquidity_x as u128)
                .unwrap_or(0)
                .checked_div(bin_array.bins[src_inner].liquidity_x as u128)
                .unwrap_or(0) as u64
        } else {
            0
        };
        let shift_move_y = if bin_array.bins[src_inner].liquidity_y > 0 {
            (move_y as u128)
                .checked_mul(bin_array.bins[src_inner].shift_liquidity_y as u128)
                .unwrap_or(0)
                .checked_div(bin_array.bins[src_inner].liquidity_y as u128)
                .unwrap_or(0) as u64
        } else {
            0
        };

        // Remove shift liquidity from source bin
        bin_array.bins[src_inner].shift_liquidity_x = bin_array.bins[src_inner]
            .shift_liquidity_x
            .saturating_sub(shift_move_x);
        bin_array.bins[src_inner].shift_liquidity_y = bin_array.bins[src_inner]
            .shift_liquidity_y
            .saturating_sub(shift_move_y);

        // Remove from source bin
        bin_array.bins[src_inner].liquidity_x =
            bin_array.bins[src_inner].liquidity_x.saturating_sub(move_x);
        bin_array.bins[src_inner].liquidity_y =
            bin_array.bins[src_inner].liquidity_y.saturating_sub(move_y);
        bin_array.bins[src_inner].total_shares = bin_array.bins[src_inner]
            .total_shares
            .saturating_sub(amount);

        // Clear source bits if empty
        if bin_array.bins[src_inner].liquidity_x == 0 && bin_array.bins[src_inner].liquidity_y == 0
        {
            let bit_index = src_bin_id.rem_euclid(896) as u32;
            bitmap::clear_bit(&mut tick_map.bitmap, bit_index);
            // H-03: Clear bin_array.active_bins bit
            bitmap::clear_bit_u64(&mut bin_array.active_bins, src_inner as u32);
        }

        // Add to destination bin
        bin_array.bins[dst_inner].liquidity_x = bin_array.bins[dst_inner]
            .liquidity_x
            .checked_add(move_x)
            .ok_or(MnmError::MathOverflow)?;
        bin_array.bins[dst_inner].liquidity_y = bin_array.bins[dst_inner]
            .liquidity_y
            .checked_add(move_y)
            .ok_or(MnmError::MathOverflow)?;
        bin_array.bins[dst_inner].total_shares = bin_array.bins[dst_inner]
            .total_shares
            .checked_add(amount)
            .ok_or(MnmError::MathOverflow)?;

        // Add shift liquidity to destination bin
        bin_array.bins[dst_inner].shift_liquidity_x = bin_array.bins[dst_inner]
            .shift_liquidity_x
            .saturating_add(shift_move_x);
        bin_array.bins[dst_inner].shift_liquidity_y = bin_array.bins[dst_inner]
            .shift_liquidity_y
            .saturating_add(shift_move_y);

        // Set destination bits
        let dst_bit_index = dst_bin_id.rem_euclid(896) as u32;
        bitmap::set_bit(&mut tick_map.bitmap, dst_bit_index);
        // H-03: Set bin_array.active_bins bit
        bitmap::set_bit_u64(&mut bin_array.active_bins, dst_inner as u32);

        // Update position liquidity: remove from source, add to dest
        position.liquidity_x[src_pos_idx] =
            position.liquidity_x[src_pos_idx].saturating_sub(move_x);
        position.liquidity_y[src_pos_idx] =
            position.liquidity_y[src_pos_idx].saturating_sub(move_y);

        // Track upper bound (informational, doesn't affect indexing)
        if dst_bin_id > position.upper_bin_id {
            position.upper_bin_id = dst_bin_id;
        }
        position.liquidity_x[dst_pos_idx] = position.liquidity_x[dst_pos_idx]
            .checked_add(move_x)
            .ok_or(MnmError::MathOverflow)?;
        position.liquidity_y[dst_pos_idx] = position.liquidity_y[dst_pos_idx]
            .checked_add(move_y)
            .ok_or(MnmError::MathOverflow)?;

        // H-05: Update checkpoints after share modifications
        position.fee_checkpoint_x[src_pos_idx] = bin_array.bins[src_inner].fee_growth_x;
        position.fee_checkpoint_y[src_pos_idx] = bin_array.bins[src_inner].fee_growth_y;
        position.fee_checkpoint_x[dst_pos_idx] = bin_array.bins[dst_inner].fee_growth_x;
        position.fee_checkpoint_y[dst_pos_idx] = bin_array.bins[dst_inner].fee_growth_y;
    }

    // L-02 fix: Update last_shift_slot to enforce cooldown on manual moves
    if shift_cooldown > 0 {
        let mut pool = ctx.accounts.pool.load_mut()?;
        pool.last_shift_slot = Clock::get()?.slot;
    }

    emit!(LiquidityMoved {
        pool: pool_key,
        position: ctx.accounts.position.key(),
        owner: ctx.accounts.owner.key(),
        move_count: source_bins.len() as u8,
    });

    Ok(())
}
