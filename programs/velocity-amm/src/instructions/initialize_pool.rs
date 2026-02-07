use anchor_lang::prelude::*;

use crate::errors::VelocityError;
use crate::state::PoolState;

#[derive(Accounts)]
#[instruction(bin_step: u16)]
pub struct InitializePool<'info> {
    #[account(
        init,
        payer = authority,
        space = 8 + std::mem::size_of::<PoolState>(),
        seeds = [b"pool", token_mint_x.key().as_ref(), token_mint_y.key().as_ref(), &bin_step.to_le_bytes()],
        bump,
    )]
    pub pool: AccountLoader<'info, PoolState>,

    /// CHECK: Validated as mint in handler
    pub token_mint_x: UncheckedAccount<'info>,
    /// CHECK: Validated as mint in handler
    pub token_mint_y: UncheckedAccount<'info>,

    #[account(mut)]
    pub authority: Signer<'info>,

    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<InitializePool>,
    bin_step: u16,
    active_bin_id: i32,
    protocol_fee_bps: u16,
    lp_fee_bps: u16,
) -> Result<()> {
    require!(bin_step >= 1 && bin_step <= 500, VelocityError::InvalidBinStep);
    require!(protocol_fee_bps < 1000, VelocityError::ExcessiveFee);
    require!(lp_fee_bps < 1000, VelocityError::ExcessiveFee);

    let mut pool = ctx.accounts.pool.load_init()?;
    pool.authority = ctx.accounts.authority.key();
    pool.token_mint_x = ctx.accounts.token_mint_x.key();
    pool.token_mint_y = ctx.accounts.token_mint_y.key();
    pool.active_bin_id = active_bin_id;
    pool.bin_step = bin_step;
    pool.protocol_fee_bps = protocol_fee_bps;
    pool.lp_fee_bps = lp_fee_bps;
    pool.bump = ctx.bumps.pool;

    Ok(())
}
