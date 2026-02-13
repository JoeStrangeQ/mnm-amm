use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::errors::MnmError;
use crate::events::{PoolPausedEvent, ProtocolFeesClaimed, ShiftConfigured};
use crate::state::PoolState;
use crate::token_utils;

#[derive(Accounts)]
pub struct PausePool<'info> {
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    #[account(constraint = authority.key() == pool.load()?.authority)]
    pub authority: Signer<'info>,
}

pub fn pause_handler(ctx: Context<PausePool>) -> Result<()> {
    let mut pool = ctx.accounts.pool.load_mut()?;
    pool.is_paused = 1;
    drop(pool);
    emit!(PoolPausedEvent {
        pool: ctx.accounts.pool.key(),
        authority: ctx.accounts.authority.key(),
        paused: true,
    });
    Ok(())
}

pub fn unpause_handler(ctx: Context<PausePool>) -> Result<()> {
    let mut pool = ctx.accounts.pool.load_mut()?;
    pool.is_paused = 0;
    drop(pool);
    emit!(PoolPausedEvent {
        pool: ctx.accounts.pool.key(),
        authority: ctx.accounts.authority.key(),
        paused: false,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct ClaimProtocolFees<'info> {
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    pub token_mint_x: Box<InterfaceAccount<'info, Mint>>,
    pub token_mint_y: Box<InterfaceAccount<'info, Mint>>,

    #[account(
        mut,
        constraint = token_vault_x.key() == pool.load()?.token_vault_x,
    )]
    pub token_vault_x: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = token_vault_y.key() == pool.load()?.token_vault_y,
    )]
    pub token_vault_y: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = recipient_x.owner == authority.key() @ MnmError::Unauthorized,
    )]
    pub recipient_x: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = recipient_y.owner == authority.key() @ MnmError::Unauthorized,
    )]
    pub recipient_y: Box<InterfaceAccount<'info, TokenAccount>>,

    #[account(constraint = authority.key() == pool.load()?.authority)]
    pub authority: Signer<'info>,

    /// Token program for mint X
    pub token_program_x: Interface<'info, TokenInterface>,
    /// Token program for mint Y
    pub token_program_y: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct ConfigureShift<'info> {
    #[account(mut)]
    pub pool: AccountLoader<'info, PoolState>,

    #[account(constraint = authority.key() == pool.load()?.authority)]
    pub authority: Signer<'info>,
}

pub fn configure_shift_handler(
    ctx: Context<ConfigureShift>,
    shift_enabled: u8,
    shift_default_mode: u8,
    max_shift_bins: u8,
    shift_cooldown_slots: u64,
) -> Result<()> {
    require!(shift_enabled <= 1, MnmError::InvalidShiftMode);
    require!(shift_default_mode <= 3, MnmError::InvalidShiftMode);

    let mut pool = ctx.accounts.pool.load_mut()?;
    pool.shift_enabled = shift_enabled;
    pool.shift_default_mode = shift_default_mode;
    pool.max_shift_bins = max_shift_bins;
    pool.shift_cooldown_slots = shift_cooldown_slots;
    drop(pool);

    emit!(ShiftConfigured {
        pool: ctx.accounts.pool.key(),
        authority: ctx.accounts.authority.key(),
        shift_enabled,
        shift_default_mode,
        max_shift_bins,
        shift_cooldown_slots,
    });

    Ok(())
}

pub fn claim_protocol_fees_handler(ctx: Context<ClaimProtocolFees>) -> Result<()> {
    let mut pool = ctx.accounts.pool.load_mut()?;
    let fees_x = pool.protocol_fees_x;
    let fees_y = pool.protocol_fees_y;
    pool.protocol_fees_x = 0;
    pool.protocol_fees_y = 0;

    let mint_x = pool.token_mint_x;
    let mint_y = pool.token_mint_y;
    let pool_bin_step = pool.bin_step;
    let pool_bump = pool.bump;
    drop(pool);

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
        &ctx.accounts.recipient_x.to_account_info(),
        &ctx.accounts.token_mint_x.to_account_info(),
        &ctx.accounts.pool.to_account_info(),
        fees_x, decimals_x, signer_seeds,
    )?;

    token_utils::transfer_from_vault(
        &ctx.accounts.token_program_y.to_account_info(),
        &ctx.accounts.token_vault_y.to_account_info(),
        &ctx.accounts.recipient_y.to_account_info(),
        &ctx.accounts.token_mint_y.to_account_info(),
        &ctx.accounts.pool.to_account_info(),
        fees_y, decimals_y, signer_seeds,
    )?;

    emit!(ProtocolFeesClaimed {
        pool: ctx.accounts.pool.key(),
        authority: ctx.accounts.authority.key(),
        fees_x,
        fees_y,
    });

    Ok(())
}
