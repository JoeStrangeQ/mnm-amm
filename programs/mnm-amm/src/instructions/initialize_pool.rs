use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

use crate::errors::MnmError;
use crate::events::PoolCreated;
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

    pub token_mint_x: Box<Account<'info, Mint>>,
    pub token_mint_y: Box<Account<'info, Mint>>,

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
    require!(bin_step >= 1 && bin_step <= 500, MnmError::InvalidBinStep);
    require!(protocol_fee_bps < 1000, MnmError::ExcessiveFee);
    require!(lp_fee_bps < 1000, MnmError::ExcessiveFee);
    // Kani verification found: compute_fee can return fee > amount if total_bps > 10000.
    // Individual checks above cap each at 999, so max total = 1998 — safe.
    // Belt-and-suspenders: explicitly validate combined fee.
    require!(
        (protocol_fee_bps as u32 + lp_fee_bps as u32) <= 10_000,
        MnmError::ExcessiveFee
    );
    require!(
        ctx.accounts.token_mint_x.key() != ctx.accounts.token_mint_y.key(),
        MnmError::InvalidTokenPair
    );
    // Cap active_bin_id dynamically based on bin_step to prevent Q64.64 overflow.
    // Larger bin_steps have a smaller safe range (e.g., bin_step=500 → ±880 bins).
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
