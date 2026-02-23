use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::errors::MnmError;
use crate::events::FeesClaimed;
use crate::math::fee_math;
use crate::state::{BinArray, PoolState, Position, BINS_PER_ARRAY, MAX_BINS_PER_POSITION};
use crate::token_utils;

/// Accounts required to claim accumulated trading fees from a position.
#[derive(Accounts)]
pub struct ClaimFees<'info> {
    /// The pool this position belongs to.
    pub pool: AccountLoader<'info, PoolState>,

    /// The LP's position with accumulated fees to claim.
    #[account(
        mut,
        has_one = pool,
        has_one = owner,
    )]
    pub position: AccountLoader<'info, Position>,

    /// The bin array containing this position's bins (for fee growth lookup).
    #[account(
        has_one = pool,
    )]
    pub bin_array: AccountLoader<'info, BinArray>,

    /// Mint of token X.
    pub token_mint_x: Box<InterfaceAccount<'info, Mint>>,
    /// Mint of token Y.
    pub token_mint_y: Box<InterfaceAccount<'info, Mint>>,

    /// Pool's token X vault PDA to transfer fees from.
    #[account(
        mut,
        constraint = token_vault_x.key() == pool.load()?.token_vault_x,
    )]
    pub token_vault_x: Box<InterfaceAccount<'info, TokenAccount>>,

    /// Pool's token Y vault PDA to transfer fees from.
    #[account(
        mut,
        constraint = token_vault_y.key() == pool.load()?.token_vault_y,
    )]
    pub token_vault_y: Box<InterfaceAccount<'info, TokenAccount>>,

    /// User's token X account to receive claimed fees.
    #[account(
        mut,
        constraint = user_token_x.owner == owner.key() @ MnmError::Unauthorized,
    )]
    pub user_token_x: Box<InterfaceAccount<'info, TokenAccount>>,

    /// User's token Y account to receive claimed fees.
    #[account(
        mut,
        constraint = user_token_y.owner == owner.key() @ MnmError::Unauthorized,
    )]
    pub user_token_y: Box<InterfaceAccount<'info, TokenAccount>>,

    /// The position owner claiming the fees.
    pub owner: Signer<'info>,

    /// Token program for mint X (Token or Token-2022).
    pub token_program_x: Interface<'info, TokenInterface>,
    /// Token program for mint Y (Token or Token-2022).
    pub token_program_y: Interface<'info, TokenInterface>,
}

/// Claim accumulated trading fees from a position.
pub fn handler(ctx: Context<ClaimFees>) -> Result<()> {
    let pool = ctx.accounts.pool.load()?;
    let mut position = ctx.accounts.position.load_mut()?;
    let bin_array = ctx.accounts.bin_array.load()?;

    let pos_lower = position.lower_bin_id;
    let expected_array_index = pos_lower.div_euclid(BINS_PER_ARRAY as i32);
    require!(
        bin_array.index == expected_array_index,
        MnmError::InvalidBinArrayIndex
    );

    let mut total_fees_x: u64 = 0;
    let mut total_fees_y: u64 = 0;

    for i in 0..MAX_BINS_PER_POSITION {
        let total_shares = position.liquidity_x[i].saturating_add(position.liquidity_y[i]);
        if total_shares > 0 {
            let bin_id = pos_lower + i as i32;
            let inner_index = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;

            let fees_x = fee_math::compute_fees_owed(
                bin_array.bins[inner_index].fee_growth_x,
                position.fee_checkpoint_x[i],
                total_shares,
            );
            let fees_y = fee_math::compute_fees_owed(
                bin_array.bins[inner_index].fee_growth_y,
                position.fee_checkpoint_y[i],
                total_shares,
            );

            total_fees_x = total_fees_x.saturating_add(fees_x);
            total_fees_y = total_fees_y.saturating_add(fees_y);

            position.fee_checkpoint_x[i] = bin_array.bins[inner_index].fee_growth_x;
            position.fee_checkpoint_y[i] = bin_array.bins[inner_index].fee_growth_y;
        }
    }

    total_fees_x = total_fees_x.saturating_add(position.fees_owed_x);
    total_fees_y = total_fees_y.saturating_add(position.fees_owed_y);

    position.fees_owed_x = 0;
    position.fees_owed_y = 0;

    let mint_x = pool.token_mint_x;
    let mint_y = pool.token_mint_y;
    let pool_bin_step = pool.bin_step;
    let pool_bump = pool.bump;
    drop(pool);
    drop(position);
    drop(bin_array);

    let signer_seeds: &[&[u8]] = &[
        b"pool",
        mint_x.as_ref(),
        mint_y.as_ref(),
        &pool_bin_step.to_le_bytes(),
        &[pool_bump],
    ];

    let decimals_x = ctx.accounts.token_mint_x.decimals;
    let decimals_y = ctx.accounts.token_mint_y.decimals;

    token_utils::transfer_from_vault(
        &ctx.accounts.token_program_x.to_account_info(),
        &ctx.accounts.token_vault_x.to_account_info(),
        &ctx.accounts.user_token_x.to_account_info(),
        &ctx.accounts.token_mint_x.to_account_info(),
        &ctx.accounts.pool.to_account_info(),
        total_fees_x,
        decimals_x,
        signer_seeds,
    )?;

    token_utils::transfer_from_vault(
        &ctx.accounts.token_program_y.to_account_info(),
        &ctx.accounts.token_vault_y.to_account_info(),
        &ctx.accounts.user_token_y.to_account_info(),
        &ctx.accounts.token_mint_y.to_account_info(),
        &ctx.accounts.pool.to_account_info(),
        total_fees_y,
        decimals_y,
        signer_seeds,
    )?;

    emit!(FeesClaimed {
        pool: ctx.accounts.pool.key(),
        position: ctx.accounts.position.key(),
        owner: ctx.accounts.owner.key(),
        fees_x: total_fees_x,
        fees_y: total_fees_y,
    });

    Ok(())
}
