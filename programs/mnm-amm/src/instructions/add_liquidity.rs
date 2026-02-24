use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::errors::MnmError;
use crate::events::LiquidityAdded;
use crate::math::{bitmap, fee_math};
use crate::state::{BinArray, PoolState, Position, TickMap, BINS_PER_ARRAY, MAX_BINS_PER_POSITION};
use crate::token_utils;

/// Parameters for adding liquidity to a single bin.
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct LiquidityParam {
    /// The bin ID to deposit into.
    pub bin_id: i32,
    /// Amount of token X to deposit into this bin.
    pub amount_x: u64,
    /// Amount of token Y to deposit into this bin.
    pub amount_y: u64,
}

/// Accounts required to add concentrated liquidity to specified bins.
#[derive(Accounts)]
pub struct AddLiquidity<'info> {
    /// The liquidity pool to deposit into.
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    /// The tick map tracking active bins for this pool.
    #[account(
        mut,
        has_one = pool,
    )]
    pub tick_map: AccountLoader<'info, TickMap>,

    /// The bin array containing the target bins for deposit.
    #[account(mut)]
    pub bin_array: AccountLoader<'info, BinArray>,

    /// The LP's position account to credit liquidity to.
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

    /// Pool's token X vault PDA receiving deposited tokens.
    #[account(
        mut,
        constraint = token_vault_x.key() == pool.load()?.token_vault_x,
    )]
    pub token_vault_x: Box<InterfaceAccount<'info, TokenAccount>>,

    /// Pool's token Y vault PDA receiving deposited tokens.
    #[account(
        mut,
        constraint = token_vault_y.key() == pool.load()?.token_vault_y,
    )]
    pub token_vault_y: Box<InterfaceAccount<'info, TokenAccount>>,

    /// User's token X account to transfer from.
    #[account(
        mut,
        constraint = user_token_x.owner == owner.key() @ MnmError::Unauthorized,
    )]
    pub user_token_x: Box<InterfaceAccount<'info, TokenAccount>>,

    /// User's token Y account to transfer from.
    #[account(
        mut,
        constraint = user_token_y.owner == owner.key() @ MnmError::Unauthorized,
    )]
    pub user_token_y: Box<InterfaceAccount<'info, TokenAccount>>,

    /// The LP owner signing the transaction.
    #[account(mut)]
    pub owner: Signer<'info>,

    /// Token program for mint X (Token or Token-2022).
    pub token_program_x: Interface<'info, TokenInterface>,
    /// Token program for mint Y (Token or Token-2022).
    pub token_program_y: Interface<'info, TokenInterface>,
}

/// Add concentrated liquidity to specified bins in the pool.
pub fn handler(ctx: Context<AddLiquidity>, liquidity_params: Vec<LiquidityParam>) -> Result<()> {
    require!(
        liquidity_params.len() <= MAX_BINS_PER_POSITION,
        MnmError::MaxBinsExceeded
    );
    require!(!liquidity_params.is_empty(), MnmError::SwapAmountTooSmall);

    let pool_key = ctx.accounts.pool.key();
    let mut pool = ctx.accounts.pool.load_mut()?;
    require!(pool.is_paused == 0, MnmError::PoolPaused);

    // Validate token programs
    require!(
        ctx.accounts.token_program_x.key() == pool.token_program_x,
        MnmError::InvalidTokenProgram
    );
    require!(
        ctx.accounts.token_program_y.key() == pool.token_program_y,
        MnmError::InvalidTokenProgram
    );

    let mut tick_map = ctx.accounts.tick_map.load_mut()?;
    let mut bin_array = ctx.accounts.bin_array.load_mut()?;
    require!(bin_array.pool == pool_key, MnmError::InvalidBinArrayIndex);

    let mut position = ctx.accounts.position.load_mut()?;

    let mut total_x: u64 = 0;
    let mut total_y: u64 = 0;

    let array_index = bin_array.index;

    for param in liquidity_params.iter() {
        let expected_array_index = param.bin_id.div_euclid(BINS_PER_ARRAY as i32);
        require!(
            expected_array_index == array_index,
            MnmError::InvalidBinArrayIndex
        );

        let inner_index = param.bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;

        require!(
            param.bin_id >= position.lower_bin_id,
            MnmError::BinIndexOutOfRange
        );
        let pos_index = (param.bin_id - position.lower_bin_id) as usize;
        require!(
            pos_index < MAX_BINS_PER_POSITION,
            MnmError::BinIndexOutOfRange
        );

        // H-05: Settle pending per-bin fees before modifying liquidity
        let total_shares =
            position.liquidity_x[pos_index].saturating_add(position.liquidity_y[pos_index]);
        if total_shares > 0 {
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
        }

        bin_array.bins[inner_index].liquidity_x = bin_array.bins[inner_index]
            .liquidity_x
            .checked_add(param.amount_x)
            .ok_or(MnmError::MathOverflow)?;
        bin_array.bins[inner_index].liquidity_y = bin_array.bins[inner_index]
            .liquidity_y
            .checked_add(param.amount_y)
            .ok_or(MnmError::MathOverflow)?;

        bin_array.bins[inner_index].total_shares = bin_array.bins[inner_index]
            .total_shares
            .checked_add(param.amount_x.saturating_add(param.amount_y))
            .ok_or(MnmError::MathOverflow)?;

        if position.shift_mode != 0 {
            bin_array.bins[inner_index].shift_liquidity_x = bin_array.bins[inner_index]
                .shift_liquidity_x
                .saturating_add(param.amount_x);
            bin_array.bins[inner_index].shift_liquidity_y = bin_array.bins[inner_index]
                .shift_liquidity_y
                .saturating_add(param.amount_y);
        }

        let bit_index = param.bin_id.rem_euclid(896) as u32;
        bitmap::set_bit(&mut tick_map.bitmap, bit_index);
        bitmap::set_bit_u64(&mut bin_array.active_bins, inner_index as u32);

        if param.bin_id > position.upper_bin_id {
            position.upper_bin_id = param.bin_id;
        }

        position.liquidity_x[pos_index] = position.liquidity_x[pos_index]
            .checked_add(param.amount_x)
            .ok_or(MnmError::MathOverflow)?;
        position.liquidity_y[pos_index] = position.liquidity_y[pos_index]
            .checked_add(param.amount_y)
            .ok_or(MnmError::MathOverflow)?;

        position.fee_checkpoint_x[pos_index] = bin_array.bins[inner_index].fee_growth_x;
        position.fee_checkpoint_y[pos_index] = bin_array.bins[inner_index].fee_growth_y;

        total_x = total_x
            .checked_add(param.amount_x)
            .ok_or(MnmError::MathOverflow)?;
        total_y = total_y
            .checked_add(param.amount_y)
            .ok_or(MnmError::MathOverflow)?;
    }

    // --- Crank-shift accounting: shares_per_bin, distribution_weights, center_bin_id ---
    // Check if this is the first deposit (all existing shares are zero)
    let is_first_deposit = position.shares_per_bin.iter().all(|&s| s == 0);

    // Update shares_per_bin additively for each deposited bin
    for param in liquidity_params.iter() {
        let pos_index = (param.bin_id - position.lower_bin_id) as usize;
        let bin_deposit = param.amount_x.saturating_add(param.amount_y);
        position.shares_per_bin[pos_index] = position.shares_per_bin[pos_index]
            .checked_add(bin_deposit)
            .ok_or(MnmError::MathOverflow)?;
    }

    // Only set distribution_weights and center_bin_id on first deposit
    if is_first_deposit {
        let total_deposit = total_x.checked_add(total_y).ok_or(MnmError::MathOverflow)?;

        if total_deposit > 0 {
            // Compute distribution weights in basis points
            let mut weight_sum: u16 = 0;
            let mut last_nonzero_idx: Option<usize> = None;

            for param in liquidity_params.iter() {
                let pos_index = (param.bin_id - position.lower_bin_id) as usize;
                let bin_deposit = param.amount_x.saturating_add(param.amount_y) as u128;
                let weight = ((bin_deposit * 10000) / total_deposit as u128) as u16;
                position.distribution_weights[pos_index] = weight;
                weight_sum = weight_sum.saturating_add(weight);
                if weight > 0 {
                    last_nonzero_idx = Some(pos_index);
                }
            }

            // Adjust last non-zero bin to make weights sum exactly to 10000
            if let Some(idx) = last_nonzero_idx {
                if weight_sum < 10000 {
                    position.distribution_weights[idx] = position.distribution_weights[idx]
                        .saturating_add(10000 - weight_sum);
                } else if weight_sum > 10000 {
                    position.distribution_weights[idx] = position.distribution_weights[idx]
                        .saturating_sub(weight_sum - 10000);
                }
            }

            // Compute deposit-weighted center bin ID
            let mut weighted_sum: i128 = 0;
            for param in liquidity_params.iter() {
                let bin_deposit = param.amount_x.saturating_add(param.amount_y) as i128;
                weighted_sum += (param.bin_id as i128) * bin_deposit;
            }
            position.center_bin_id = (weighted_sum / total_deposit as i128) as i32;
        }
    }

    pool.total_liquidity_x = pool
        .total_liquidity_x
        .checked_add(total_x)
        .ok_or(MnmError::MathOverflow)?;
    pool.total_liquidity_y = pool
        .total_liquidity_y
        .checked_add(total_y)
        .ok_or(MnmError::MathOverflow)?;

    let bin_count = liquidity_params.len() as u8;

    drop(pool);
    drop(tick_map);
    drop(bin_array);
    drop(position);

    let decimals_x = ctx.accounts.token_mint_x.decimals;
    let decimals_y = ctx.accounts.token_mint_y.decimals;

    token_utils::transfer_from_user(
        &ctx.accounts.token_program_x.to_account_info(),
        &ctx.accounts.user_token_x.to_account_info(),
        &ctx.accounts.token_vault_x.to_account_info(),
        &ctx.accounts.token_mint_x.to_account_info(),
        &ctx.accounts.owner.to_account_info(),
        total_x,
        decimals_x,
    )?;

    token_utils::transfer_from_user(
        &ctx.accounts.token_program_y.to_account_info(),
        &ctx.accounts.user_token_y.to_account_info(),
        &ctx.accounts.token_vault_y.to_account_info(),
        &ctx.accounts.token_mint_y.to_account_info(),
        &ctx.accounts.owner.to_account_info(),
        total_y,
        decimals_y,
    )?;

    emit!(LiquidityAdded {
        pool: pool_key,
        position: ctx.accounts.position.key(),
        owner: ctx.accounts.owner.key(),
        total_x,
        total_y,
        bin_count,
    });

    Ok(())
}
