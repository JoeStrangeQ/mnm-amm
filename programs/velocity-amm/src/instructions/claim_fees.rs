use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::events::FeesClaimed;
use crate::math::fee_math;
use crate::state::{PoolState, Position};

#[derive(Accounts)]
pub struct ClaimFees<'info> {
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    #[account(
        mut,
        has_one = pool,
        has_one = owner,
    )]
    pub position: AccountLoader<'info, Position>,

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

    #[account(mut)]
    pub user_token_x: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub user_token_y: Box<Account<'info, TokenAccount>>,

    pub owner: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn handler(ctx: Context<ClaimFees>) -> Result<()> {
    let pool = ctx.accounts.pool.load()?;
    let mut position = ctx.accounts.position.load_mut()?;

    // Compute total position liquidity for fee calculation
    let mut total_shares: u64 = 0;
    for i in 0..64 {
        total_shares = total_shares.saturating_add(position.liquidity_shares[i]);
    }

    // Compute fees owed based on global fee growth delta
    let fees_x = fee_math::compute_fees_owed(
        pool.fee_growth_global_x,
        position.fee_growth_inside_x,
        total_shares,
    );
    let fees_y = fee_math::compute_fees_owed(
        pool.fee_growth_global_y,
        position.fee_growth_inside_y,
        total_shares,
    );

    // Add any previously accumulated unclaimed fees
    let total_fees_x = position.fees_owed_x.saturating_add(fees_x);
    let total_fees_y = position.fees_owed_y.saturating_add(fees_y);

    // Update position checkpoints
    position.fee_growth_inside_x = pool.fee_growth_global_x;
    position.fee_growth_inside_y = pool.fee_growth_global_y;
    position.fees_owed_x = 0;
    position.fees_owed_y = 0;

    // Build PDA signer seeds
    let mint_x = pool.token_mint_x;
    let mint_y = pool.token_mint_y;
    let pool_bin_step = pool.bin_step;
    let pool_bump = pool.bump;
    drop(pool);
    drop(position);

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
