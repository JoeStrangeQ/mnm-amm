use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::errors::MnmError;
use crate::events::LiquidityRemoved;
use crate::math::{bitmap, fee_math};
use crate::state::{BinArray, PoolState, Position, TickMap, BINS_PER_ARRAY, MAX_BINS_PER_POSITION};
use crate::token_utils;

/// Accounts required to remove liquidity from a position.
#[derive(Accounts)]
pub struct RemoveLiquidity<'info> {
    /// The pool to withdraw liquidity from.
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    /// The tick map tracking active bins (updated when bins become empty).
    #[account(
        mut,
        has_one = pool,
    )]
    pub tick_map: AccountLoader<'info, TickMap>,

    /// The bin array containing the bins to withdraw from.
    #[account(mut)]
    pub bin_array: AccountLoader<'info, BinArray>,

    /// The LP's position to withdraw liquidity from.
    #[account(
        mut,
        has_one = pool,
        has_one = owner,
    )]
    pub position: AccountLoader<'info, Position>,

    /// Mint of token X.
    pub token_mint_x: Box<InterfaceAccount<'info, Mint>>,
    /// Mint of token Y.
    pub token_mint_y: Box<InterfaceAccount<'info, Mint>>,

    /// Pool's token X vault PDA to transfer withdrawn tokens from.
    #[account(
        mut,
        constraint = token_vault_x.key() == pool.load()?.token_vault_x,
    )]
    pub token_vault_x: Box<InterfaceAccount<'info, TokenAccount>>,

    /// Pool's token Y vault PDA to transfer withdrawn tokens from.
    #[account(
        mut,
        constraint = token_vault_y.key() == pool.load()?.token_vault_y,
    )]
    pub token_vault_y: Box<InterfaceAccount<'info, TokenAccount>>,

    /// User's token X account to receive withdrawn tokens.
    #[account(
        mut,
        constraint = user_token_x.owner == owner.key() @ MnmError::Unauthorized,
    )]
    pub user_token_x: Box<InterfaceAccount<'info, TokenAccount>>,

    /// User's token Y account to receive withdrawn tokens.
    #[account(
        mut,
        constraint = user_token_y.owner == owner.key() @ MnmError::Unauthorized,
    )]
    pub user_token_y: Box<InterfaceAccount<'info, TokenAccount>>,

    /// The LP owner withdrawing liquidity.
    pub owner: Signer<'info>,

    /// Token program for mint X (Token or Token-2022).
    pub token_program_x: Interface<'info, TokenInterface>,
    /// Token program for mint Y (Token or Token-2022).
    pub token_program_y: Interface<'info, TokenInterface>,
}

/// Remove liquidity from a position.
pub fn handler(ctx: Context<RemoveLiquidity>, bin_ids: Vec<i32>, amounts: Vec<u64>) -> Result<()> {
    require!(
        bin_ids.len() == amounts.len(),
        MnmError::MismatchedBinCounts
    );
    require!(
        bin_ids.len() <= MAX_BINS_PER_POSITION,
        MnmError::MaxBinsExceeded
    );
    require!(!bin_ids.is_empty(), MnmError::EmptyPosition);

    let pool_key = ctx.accounts.pool.key();
    let mut pool = ctx.accounts.pool.load_mut()?;
    require!(pool.is_paused == 0, MnmError::PoolPaused);

    let mut tick_map = ctx.accounts.tick_map.load_mut()?;
    let mut bin_array = ctx.accounts.bin_array.load_mut()?;
    require!(bin_array.pool == pool_key, MnmError::InvalidBinArrayIndex);

    let mut position = ctx.accounts.position.load_mut()?;

    let mut total_x: u64 = 0;
    let mut total_y: u64 = 0;

    let array_index = bin_array.index;

    for i in 0..bin_ids.len() {
        let bin_id = bin_ids[i];
        let share_amount = amounts[i];

        let expected_array_index = bin_id.div_euclid(BINS_PER_ARRAY as i32);
        require!(
            expected_array_index == array_index,
            MnmError::InvalidBinArrayIndex
        );

        let inner_index = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;

        let pos_index = (bin_id - position.lower_bin_id) as usize;
        require!(
            pos_index < MAX_BINS_PER_POSITION,
            MnmError::BinIndexOutOfRange
        );
        let pos_liq_x = position.liquidity_x[pos_index];
        let pos_liq_y = position.liquidity_y[pos_index];
        let total_shares = pos_liq_x.saturating_add(pos_liq_y);
        require!(
            total_shares >= share_amount,
            MnmError::InsufficientLiquidity
        );

        // H-05: Settle pending per-bin fees before modifying liquidity
        let fees_x = fee_math::compute_fees_owed(
            bin_array.bins[inner_index].fee_growth_x,
            position.fee_checkpoint_x[pos_index],
            total_shares,
        );
        let fees_y = fee_math::compute_fees_owed(
            bin_array.bins[inner_index].fee_growth_y,
            position.fee_checkpoint_y[pos_index],
            total_shares,
        );
        position.fees_owed_x = position.fees_owed_x.saturating_add(fees_x);
        position.fees_owed_y = position.fees_owed_y.saturating_add(fees_y);

        let bin = &mut bin_array.bins[inner_index];

        // Withdraw proportionally based on the BIN's current token composition,
        // using the bin's total_shares as the denominator for multi-LP support.
        // The fraction of the bin being removed = share_amount / bin.total_shares.
        let fraction_num = share_amount as u128;
        let fraction_den = bin.total_shares as u128;
        let withdraw_x = if fraction_den > 0 {
            ((bin.liquidity_x as u128 * fraction_num) / fraction_den) as u64
        } else {
            0
        };
        let withdraw_y = if fraction_den > 0 {
            ((bin.liquidity_y as u128 * fraction_num) / fraction_den) as u64
        } else {
            0
        };

        if bin.liquidity_x > 0 {
            let shift_remove_x = (withdraw_x as u128)
                .checked_mul(bin.shift_liquidity_x as u128)
                .unwrap_or(0)
                .checked_div(bin.liquidity_x as u128)
                .unwrap_or(0) as u64;
            bin.shift_liquidity_x = bin.shift_liquidity_x.saturating_sub(shift_remove_x);
        }
        if bin.liquidity_y > 0 {
            let shift_remove_y = (withdraw_y as u128)
                .checked_mul(bin.shift_liquidity_y as u128)
                .unwrap_or(0)
                .checked_div(bin.liquidity_y as u128)
                .unwrap_or(0) as u64;
            bin.shift_liquidity_y = bin.shift_liquidity_y.saturating_sub(shift_remove_y);
        }

        bin.liquidity_x = bin.liquidity_x.saturating_sub(withdraw_x);
        bin.liquidity_y = bin.liquidity_y.saturating_sub(withdraw_y);
        bin.total_shares = bin.total_shares.saturating_sub(share_amount);

        if bin.liquidity_x == 0 && bin.liquidity_y == 0 {
            let bit_index = bin_id.rem_euclid(896) as u32;
            bitmap::clear_bit(&mut tick_map.bitmap, bit_index);
            bitmap::clear_bit_u64(&mut bin_array.active_bins, inner_index as u32);
        }

        // Update position shares proportionally to fraction removed.
        // Use position's own shares (not bin-derived withdrawal amounts) to
        // ensure clean zeroing on full withdrawal.
        let pos_remove_x = if fraction_den > 0 {
            ((pos_liq_x as u128 * fraction_num) / fraction_den) as u64
        } else {
            0
        };
        let pos_remove_y = if fraction_den > 0 {
            ((pos_liq_y as u128 * fraction_num) / fraction_den) as u64
        } else {
            0
        };
        position.liquidity_x[pos_index] =
            position.liquidity_x[pos_index].saturating_sub(pos_remove_x);
        position.liquidity_y[pos_index] =
            position.liquidity_y[pos_index].saturating_sub(pos_remove_y);

        // Update shares_per_bin proportionally
        if fraction_den > 0 {
            let shares_remove = ((position.shares_per_bin[pos_index] as u128 * fraction_num)
                / fraction_den) as u64;
            position.shares_per_bin[pos_index] =
                position.shares_per_bin[pos_index].saturating_sub(shares_remove);
        }

        position.fee_checkpoint_x[pos_index] = bin_array.bins[inner_index].fee_growth_x;
        position.fee_checkpoint_y[pos_index] = bin_array.bins[inner_index].fee_growth_y;

        total_x = total_x.saturating_add(withdraw_x);
        total_y = total_y.saturating_add(withdraw_y);
    }

    pool.total_liquidity_x = pool.total_liquidity_x.saturating_sub(total_x);
    pool.total_liquidity_y = pool.total_liquidity_y.saturating_sub(total_y);

    let bin_count = bin_ids.len() as u8;

    let mint_x = pool.token_mint_x;
    let mint_y = pool.token_mint_y;
    let pool_bin_step = pool.bin_step;
    let pool_bump = pool.bump;
    let proto_fees_x = pool.protocol_fees_x;
    let proto_fees_y = pool.protocol_fees_y;
    drop(pool);
    drop(tick_map);
    drop(bin_array);
    drop(position);

    let signer_seeds: &[&[u8]] = &[
        b"pool",
        mint_x.as_ref(),
        mint_y.as_ref(),
        &pool_bin_step.to_le_bytes(),
        &[pool_bump],
    ];

    let decimals_x = ctx.accounts.token_mint_x.decimals;
    let decimals_y = ctx.accounts.token_mint_y.decimals;

    // Safety cap: never withdraw more than the vault actually holds
    // (minus protocol fees which are reserved for admin claim).
    // This protects against accumulated rounding errors in fee math.
    let vault_x_balance = ctx.accounts.token_vault_x.amount;
    let vault_y_balance = ctx.accounts.token_vault_y.amount;
    let available_x = vault_x_balance.saturating_sub(proto_fees_x);
    let available_y = vault_y_balance.saturating_sub(proto_fees_y);

    let capped_x = std::cmp::min(total_x, available_x);
    let capped_y = std::cmp::min(total_y, available_y);

    token_utils::transfer_from_vault(
        &ctx.accounts.token_program_x.to_account_info(),
        &ctx.accounts.token_vault_x.to_account_info(),
        &ctx.accounts.user_token_x.to_account_info(),
        &ctx.accounts.token_mint_x.to_account_info(),
        &ctx.accounts.pool.to_account_info(),
        capped_x,
        decimals_x,
        signer_seeds,
    )?;

    token_utils::transfer_from_vault(
        &ctx.accounts.token_program_y.to_account_info(),
        &ctx.accounts.token_vault_y.to_account_info(),
        &ctx.accounts.user_token_y.to_account_info(),
        &ctx.accounts.token_mint_y.to_account_info(),
        &ctx.accounts.pool.to_account_info(),
        capped_y,
        decimals_y,
        signer_seeds,
    )?;

    emit!(LiquidityRemoved {
        pool: pool_key,
        position: ctx.accounts.position.key(),
        owner: ctx.accounts.owner.key(),
        total_x,
        total_y,
        bin_count,
    });

    Ok(())
}
