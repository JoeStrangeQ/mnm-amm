use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenInterface};

use crate::errors::MnmError;
use crate::events::PoolCreated;
use crate::state::PoolState;

/// Accounts required to initialize a new liquidity pool.
#[derive(Accounts)]
#[instruction(bin_step: u16)]
pub struct InitializePool<'info> {
    /// The pool PDA to initialize (seeded by mint_x + mint_y + bin_step).
    #[account(
        init,
        payer = authority,
        space = 8 + std::mem::size_of::<PoolState>(),
        seeds = [b"pool", token_mint_x.key().as_ref(), token_mint_y.key().as_ref(), &bin_step.to_le_bytes()],
        bump,
    )]
    pub pool: AccountLoader<'info, PoolState>,

    /// Mint of token X.
    pub token_mint_x: Box<InterfaceAccount<'info, Mint>>,
    /// Mint of token Y.
    pub token_mint_y: Box<InterfaceAccount<'info, Mint>>,

    /// Token program for mint X (Token or Token-2022).
    pub token_program_x: Interface<'info, TokenInterface>,
    /// Token program for mint Y (Token or Token-2022).
    pub token_program_y: Interface<'info, TokenInterface>,

    /// The pool creator/admin who pays for account rent and becomes the authority.
    #[account(mut)]
    pub authority: Signer<'info>,

    /// Solana system program for account creation.
    pub system_program: Program<'info, System>,
}

/// Initialize a new liquidity pool with the specified parameters.
pub fn handler(
    ctx: Context<InitializePool>,
    bin_step: u16,
    active_bin_id: i32,
    protocol_fee_bps: u16,
    lp_fee_bps: u16,
) -> Result<()> {
    require!(bin_step >= 1 && bin_step <= 500, MnmError::InvalidBinStep);
    require!(protocol_fee_bps < 1000, MnmError::ExcessiveFee);
    require!(lp_fee_bps < 1000, MnmError::ExcessiveFee);
    require!(
        (protocol_fee_bps as u32 + lp_fee_bps as u32) <= 10_000,
        MnmError::ExcessiveFee
    );
    require!(
        ctx.accounts.token_mint_x.key() != ctx.accounts.token_mint_y.key(),
        MnmError::InvalidTokenPair
    );

    // Validate that the token programs own their respective mints
    require!(
        *ctx.accounts.token_mint_x.to_account_info().owner == ctx.accounts.token_program_x.key(),
        MnmError::InvalidTokenProgram
    );
    require!(
        *ctx.accounts.token_mint_y.to_account_info().owner == ctx.accounts.token_program_y.key(),
        MnmError::InvalidTokenProgram
    );

    let max_bin = crate::math::bin_math::max_safe_bin_id(bin_step);
    require!(
        active_bin_id >= -max_bin && active_bin_id <= max_bin,
        MnmError::ActiveBinIdOutOfRange
    );

    let mut pool = ctx.accounts.pool.load_init()?;
    pool.authority = ctx.accounts.authority.key();
    pool.token_mint_x = ctx.accounts.token_mint_x.key();
    pool.token_mint_y = ctx.accounts.token_mint_y.key();
    pool.active_bin_id = active_bin_id;
    pool.bin_step = bin_step;
    pool.protocol_fee_bps = protocol_fee_bps;
    pool.lp_fee_bps = lp_fee_bps;
    pool.bump = ctx.bumps.pool;
    pool.token_program_x = ctx.accounts.token_program_x.key();
    pool.token_program_y = ctx.accounts.token_program_y.key();

    emit!(PoolCreated {
        pool: ctx.accounts.pool.key(),
        authority: ctx.accounts.authority.key(),
        token_mint_x: ctx.accounts.token_mint_x.key(),
        token_mint_y: ctx.accounts.token_mint_y.key(),
        bin_step,
        active_bin_id,
    });

    Ok(())
}
