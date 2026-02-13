use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::errors::MnmError;
use crate::state::PoolState;

#[derive(Accounts)]
pub struct InitializeVaults<'info> {
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    pub token_mint_x: Box<InterfaceAccount<'info, Mint>>,
    pub token_mint_y: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        init,
        payer = authority,
        token::mint = token_mint_x,
        token::authority = pool,
        token::token_program = token_program_x,
        seeds = [b"vault_x", pool.key().as_ref()],
        bump,
    )]
    pub token_vault_x: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(
        init,
        payer = authority,
        token::mint = token_mint_y,
        token::authority = pool,
        token::token_program = token_program_y,
        seeds = [b"vault_y", pool.key().as_ref()],
        bump,
    )]
    pub token_vault_y: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = authority.key() == pool.load()?.authority,
    )]
    pub authority: Signer<'info>,

    /// Token program for mint X (Token or Token-2022)
    pub token_program_x: Interface<'info, TokenInterface>,
    /// Token program for mint Y (Token or Token-2022)
    pub token_program_y: Interface<'info, TokenInterface>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<InitializeVaults>) -> Result<()> {
    let mut pool = ctx.accounts.pool.load_mut()?;
    // Validate mints match pool configuration
    require!(
        ctx.accounts.token_mint_x.key() == pool.token_mint_x,
        MnmError::InvalidTokenPair
    );
    require!(
        ctx.accounts.token_mint_y.key() == pool.token_mint_y,
        MnmError::InvalidTokenPair
    );
    // Validate token programs match what was stored during pool init
    require!(
        ctx.accounts.token_program_x.key() == pool.token_program_x,
        MnmError::InvalidTokenProgram
    );
    require!(
        ctx.accounts.token_program_y.key() == pool.token_program_y,
        MnmError::InvalidTokenProgram
    );

    pool.token_vault_x = ctx.accounts.token_vault_x.key();
    pool.token_vault_y = ctx.accounts.token_vault_y.key();

    Ok(())
}
