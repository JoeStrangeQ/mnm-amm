use anchor_lang::prelude::*;
use anchor_lang::solana_program;
use anchor_spl::token_interface::TokenAccount;

use crate::errors::MnmError;
use crate::events::PoolClosed;
use crate::state::PoolState;

/// Accounts required to close an empty pool and reclaim rent (authority only).
#[derive(Accounts)]
pub struct ClosePool<'info> {
    /// The pool to close. Must have zero liquidity and zero protocol fees.
    #[account(
        mut,
        has_one = authority,
    )]
    pub pool: AccountLoader<'info, PoolState>,

    /// Pool's token X vault (must be empty).
    #[account(
        constraint = token_vault_x.key() == pool.load()?.token_vault_x,
    )]
    pub token_vault_x: Box<InterfaceAccount<'info, TokenAccount>>,

    /// Pool's token Y vault (must be empty).
    #[account(
        constraint = token_vault_y.key() == pool.load()?.token_vault_y,
    )]
    pub token_vault_y: Box<InterfaceAccount<'info, TokenAccount>>,

    /// The pool authority who receives reclaimed rent.
    #[account(mut)]
    pub authority: Signer<'info>,
}

/// Close an empty pool and reclaim rent (authority only).
pub fn handler(ctx: Context<ClosePool>) -> Result<()> {
    let pool = ctx.accounts.pool.load()?;

    // Pool must have no liquidity
    require!(
        pool.total_liquidity_x == 0 && pool.total_liquidity_y == 0,
        MnmError::PoolNotEmpty
    );

    // Protocol fees must be claimed first
    require!(
        pool.protocol_fees_x == 0 && pool.protocol_fees_y == 0,
        MnmError::PoolNotEmpty
    );

    drop(pool);

    // Both vaults must be empty
    require!(
        ctx.accounts.token_vault_x.amount == 0 && ctx.accounts.token_vault_y.amount == 0,
        MnmError::PoolNotEmpty
    );

    emit!(PoolClosed {
        pool: ctx.accounts.pool.key(),
        authority: ctx.accounts.authority.key(),
    });

    // Manually close zero_copy account: zero data, transfer lamports, assign to system program
    let pool_info = ctx.accounts.pool.to_account_info();
    let authority_info = ctx.accounts.authority.to_account_info();

    // Zero the account data
    let mut data = pool_info.try_borrow_mut_data()?;
    data.fill(0);
    drop(data);

    // Transfer all lamports to authority
    let lamports = pool_info.lamports();
    **pool_info.try_borrow_mut_lamports()? = 0;
    **authority_info.try_borrow_mut_lamports()? = authority_info
        .lamports()
        .checked_add(lamports)
        .ok_or(MnmError::MathOverflow)?;

    // Assign to system program
    pool_info.assign(&solana_program::system_program::ID);
    pool_info.resize(0)?;

    Ok(())
}
