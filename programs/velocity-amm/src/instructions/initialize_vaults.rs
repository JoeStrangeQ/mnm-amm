use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::errors::VelocityError;
use crate::state::PoolState;

#[derive(Accounts)]
pub struct InitializeVaults<'info> {
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    pub token_mint_x: Box<Account<'info, Mint>>,
    pub token_mint_y: Box<Account<'info, Mint>>,

    #[account(
        init,
        payer = authority,
        token::mint = token_mint_x,
        token::authority = pool,
        seeds = [b"vault_x", pool.key().as_ref()],
        bump,
    )]
    pub token_vault_x: Box<Account<'info, TokenAccount>>,

    #[account(
        init,
        payer = authority,
        token::mint = token_mint_y,
        token::authority = pool,
        seeds = [b"vault_y", pool.key().as_ref()],
        bump,
    )]
    pub token_vault_y: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = authority.key() == pool.load()?.authority,
    )]
    pub authority: Signer<'info>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub rent: Sysvar<'info, Rent>,
}

pub fn handler(ctx: Context<InitializeVaults>) -> Result<()> {
    let mut pool = ctx.accounts.pool.load_mut()?;
    // Validate mints match pool configuration (C-02 fix)
    require!(
        ctx.accounts.token_mint_x.key() == pool.token_mint_x,
        VelocityError::InvalidTokenPair
    );
    require!(
        ctx.accounts.token_mint_y.key() == pool.token_mint_y,
        VelocityError::InvalidTokenPair
    );
    pool.token_vault_x = ctx.accounts.token_vault_x.key();
    pool.token_vault_y = ctx.accounts.token_vault_y.key();

    Ok(())
}
