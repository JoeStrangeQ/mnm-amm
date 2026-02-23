use anchor_lang::prelude::*;
use anchor_lang::solana_program;
use anchor_spl::token_interface::{self, CloseAccount, TokenAccount, TokenInterface};

use crate::errors::MnmError;
use crate::state::PoolState;

#[derive(Accounts)]
pub struct CloseVaults<'info> {
    /// The pool whose vaults are being closed (may already be closed/zeroed).
    /// CHECK: We derive vault PDAs from this key and verify authority.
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
    let pool_key = ctx.accounts.pool.key();

    // Authorization: try loading pool for authority check, or require deploy authority
    let pool_info = ctx.accounts.pool.to_account_info();
    if pool_info.lamports() > 0 && pool_info.data_len() > 0 {
        let pool_loader: AccountLoader<PoolState> =
            AccountLoader::try_from(&pool_info).map_err(|_| MnmError::Unauthorized)?;
        let pool = pool_loader.load().map_err(|_| MnmError::Unauthorized)?;
        require!(authority_key == pool.authority, MnmError::Unauthorized);
    } else {
        // Pool already closed — only deploy authority can clean up
        require!(
            authority_key == crate::DEPLOY_AUTHORITY,
            MnmError::Unauthorized
        );
    }

    // Both vaults must have 0 balance
    require!(
        ctx.accounts.token_vault_x.amount == 0,
        MnmError::VaultNotEmpty
    );
    require!(
        ctx.accounts.token_vault_y.amount == 0,
        MnmError::VaultNotEmpty
    );

    // Find pool PDA bump for signing
    // Pool PDA seeds: [b"pool", token_mint_x, token_mint_y, &bin_step.to_le_bytes()]
    // We can't reconstruct these without the mints/bin_step, so we use a different approach:
    // The vault authority is the pool PDA itself. We need the pool to sign the close_account CPI.
    // Since the pool may be closed, we need its bump. We'll derive it.
    //
    // Actually, vault authority = pool key. If pool is closed (0 lamports, system-owned),
    // it can't sign CPIs. We need the pool PDA to still be usable as a signer.
    // For PDA signing we just need the seeds + bump, the account doesn't need to exist.
    // But we need to know the pool seeds... which requires mint_x, mint_y, bin_step.
    //
    // Simpler: require pool to still exist (close vaults BEFORE closing pool).
    // Or pass mints and bin_step as args.

    // For now: require the pool account to still have the PDA data so we can derive signer seeds.
    // If pool is already closed, vaults can't be closed via CPI (no PDA signer).
    // So pool MUST still exist for vault closing.
    require!(
        pool_info.lamports() > 0 && pool_info.data_len() > 0,
        MnmError::PoolAlreadyClosed
    );

    let pool_loader: AccountLoader<PoolState> = AccountLoader::try_from(&pool_info)?;
    let pool = pool_loader.load()?;
    let mint_x = pool.token_mint_x;
    let mint_y = pool.token_mint_y;
    let bin_step = pool.bin_step;
    let pool_bump = pool.bump;
    drop(pool);

    let bin_step_bytes = bin_step.to_le_bytes();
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
