use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, CloseAccount, TokenAccount, TokenInterface};

use crate::errors::MnmError;
use crate::state::PoolState;

#[derive(Accounts)]
pub struct CloseVaults<'info> {
    /// The pool whose vaults are being closed — must still exist for PDA signing.
    /// CHECK: Manually validated below for authority + seed extraction.
    pub pool: UncheckedAccount<'info>,

    /// Token X vault PDA.
    #[account(
        mut,
        seeds = [b"vault_x", pool.key().as_ref()],
        bump,
    )]
    pub token_vault_x: Box<InterfaceAccount<'info, TokenAccount>>,

    /// Token Y vault PDA.
    #[account(
        mut,
        seeds = [b"vault_y", pool.key().as_ref()],
        bump,
    )]
    pub token_vault_y: Box<InterfaceAccount<'info, TokenAccount>>,

    /// Authority receiving rent — must be pool authority.
    #[account(mut)]
    pub authority: Signer<'info>,

    /// Token program for vault X.
    pub token_program_x: Interface<'info, TokenInterface>,
    /// Token program for vault Y.
    pub token_program_y: Interface<'info, TokenInterface>,
}

pub fn handler(ctx: Context<CloseVaults>) -> Result<()> {
    let authority_key = ctx.accounts.authority.key();

    // Pool must still exist for PDA signing on vault close CPI
    let pool_data = ctx.accounts.pool.try_borrow_data()?;
    require!(
        pool_data.len() >= 8 + std::mem::size_of::<PoolState>(),
        MnmError::PoolAlreadyClosed
    );

    // Read fields from pool data (Anchor discriminator = 8 bytes, then PoolState)
    // PoolState layout: authority(32) + mint_x(32) + mint_y(32) + vault_x(32) + vault_y(32) + active_bin_id(4) + bin_step(2) + ...
    let disc = 8usize;
    // authority at disc+0
    let pool_authority = Pubkey::from(<[u8; 32]>::try_from(&pool_data[disc..disc + 32]).unwrap());
    require!(authority_key == pool_authority, MnmError::Unauthorized);
    // token_mint_x at disc+32
    let mint_x = Pubkey::from(<[u8; 32]>::try_from(&pool_data[disc + 32..disc + 64]).unwrap());
    // token_mint_y at disc+64
    let mint_y = Pubkey::from(<[u8; 32]>::try_from(&pool_data[disc + 64..disc + 96]).unwrap());
    // active_bin_id(i32) at disc+160, bin_step(u16) at disc+164
    let bin_step = u16::from_le_bytes(pool_data[disc + 164..disc + 166].try_into().unwrap());
    // bump: find offset — after _padding1, we have various u64/u128 fields... need exact offset
    // For now, derive bump from PDA instead
    drop(pool_data);

    let bin_step_bytes = bin_step.to_le_bytes();
    let (_, pool_bump) = Pubkey::find_program_address(
        &[b"pool", mint_x.as_ref(), mint_y.as_ref(), &bin_step_bytes],
        ctx.program_id,
    );

    // Both vaults must have 0 balance
    require!(
        ctx.accounts.token_vault_x.amount == 0,
        MnmError::VaultNotEmpty
    );
    require!(
        ctx.accounts.token_vault_y.amount == 0,
        MnmError::VaultNotEmpty
    );

    let pool_seeds: &[&[u8]] = &[
        b"pool",
        mint_x.as_ref(),
        mint_y.as_ref(),
        &bin_step_bytes,
        std::slice::from_ref(&pool_bump),
    ];

    // Close vault X
    token_interface::close_account(CpiContext::new_with_signer(
        ctx.accounts.token_program_x.to_account_info(),
        CloseAccount {
            account: ctx.accounts.token_vault_x.to_account_info(),
            destination: ctx.accounts.authority.to_account_info(),
            authority: ctx.accounts.pool.to_account_info(),
        },
        &[pool_seeds],
    ))?;

    // Close vault Y
    token_interface::close_account(CpiContext::new_with_signer(
        ctx.accounts.token_program_y.to_account_info(),
        CloseAccount {
            account: ctx.accounts.token_vault_y.to_account_info(),
            destination: ctx.accounts.authority.to_account_info(),
            authority: ctx.accounts.pool.to_account_info(),
        },
        &[pool_seeds],
    ))?;

    Ok(())
}
