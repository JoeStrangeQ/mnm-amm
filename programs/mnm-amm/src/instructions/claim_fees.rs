use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::errors::MnmError;
use crate::events::FeesClaimed;
use crate::math::fee_math;
use crate::state::{BinArray, BINS_PER_ARRAY, PoolState, Position, MAX_BINS_PER_POSITION};

#[derive(Accounts)]
pub struct ClaimFees<'info> {
    pub pool: AccountLoader<'info, PoolState>,

    #[account(
        mut,
        has_one = pool,
        has_one = owner,
    )]
    pub position: AccountLoader<'info, Position>,

    /// H-05: BinArray is now required to read per-bin fee growth accumulators.
    #[account(
        has_one = pool,
    )]
    pub bin_array: AccountLoader<'info, BinArray>,

    #[account(
        mut,
        constraint = token_vault_x.key() == pool.load()?.token_vault_x,
    )]
    pub token_vault_x: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = token_vault_y.key() == pool.load()?.token_vault_y,
    )]
    pub token_vault_y: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = user_token_x.owner == owner.key() @ MnmError::Unauthorized,
    )]
    pub user_token_x: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = user_token_y.owner == owner.key() @ MnmError::Unauthorized,
    )]
    pub user_token_y: Box<Account<'info, TokenAccount>>,

    pub owner: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn handler(ctx: Context<ClaimFees>) -> Result<()> {
    let pool = ctx.accounts.pool.load()?;
    let mut position = ctx.accounts.position.load_mut()?;
    let bin_array = ctx.accounts.bin_array.load()?;

    // Validate the bin_array covers this position's range
    let pos_lower = position.lower_bin_id;
    let expected_array_index = pos_lower.div_euclid(BINS_PER_ARRAY as i32);
    require!(bin_array.index == expected_array_index, MnmError::InvalidBinArrayIndex);

    // H-05: Compute per-bin fees using bin-level fee growth accumulators
    let mut total_fees_x: u64 = 0;
    let mut total_fees_y: u64 = 0;

    for i in 0..MAX_BINS_PER_POSITION {
        if position.liquidity_shares[i] > 0 {
            let bin_id = pos_lower + i as i32;
            let inner_index = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;

            let fees_x = fee_math::compute_fees_owed(
                bin_array.bins[inner_index].fee_growth_x,
                position.fee_checkpoint_x[i],
                position.liquidity_shares[i],
            );
            let fees_y = fee_math::compute_fees_owed(
                bin_array.bins[inner_index].fee_growth_y,
                position.fee_checkpoint_y[i],
                position.liquidity_shares[i],
            );

            total_fees_x = total_fees_x.saturating_add(fees_x);
            total_fees_y = total_fees_y.saturating_add(fees_y);

            // Update checkpoint to current bin fee growth
            position.fee_checkpoint_x[i] = bin_array.bins[inner_index].fee_growth_x;
            position.fee_checkpoint_y[i] = bin_array.bins[inner_index].fee_growth_y;
        }
    }

    // Add any previously accumulated unclaimed fees
    total_fees_x = total_fees_x.saturating_add(position.fees_owed_x);
    total_fees_y = total_fees_y.saturating_add(position.fees_owed_y);

    // Reset accumulated fees
    position.fees_owed_x = 0;
    position.fees_owed_y = 0;

    // Build PDA signer seeds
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

    // Transfer fee X from vault to user
    if total_fees_x > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.token_vault_x.to_account_info(),
                    to: ctx.accounts.user_token_x.to_account_info(),
                    authority: ctx.accounts.pool.to_account_info(),
                },
                &[signer_seeds],
            ),
            total_fees_x,
        )?;
    }

    // Transfer fee Y from vault to user
    if total_fees_y > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.token_vault_y.to_account_info(),
                    to: ctx.accounts.user_token_y.to_account_info(),
                    authority: ctx.accounts.pool.to_account_info(),
                },
                &[signer_seeds],
            ),
            total_fees_y,
        )?;
    }

    emit!(FeesClaimed {
        pool: ctx.accounts.pool.key(),
        position: ctx.accounts.position.key(),
        owner: ctx.accounts.owner.key(),
        fees_x: total_fees_x,
        fees_y: total_fees_y,
    });

    Ok(())
}
