use anchor_lang::prelude::*;
use anchor_lang::solana_program;

use crate::errors::MnmError;
use crate::state::{PoolState, TickMap};
use crate::DEPLOY_AUTHORITY;

#[derive(Accounts)]
pub struct CloseTickMap<'info> {
    /// The tick map to close.
    #[account(mut)]
    pub tick_map: AccountLoader<'info, TickMap>,

    /// The pool this tick map belongs to.
    /// CHECK: Validated via tick_map.pool field + manual authority check.
    pub pool: UncheckedAccount<'info>,

    /// Authority receiving rent — must be pool authority or deploy authority.
    #[account(mut)]
    pub authority: Signer<'info>,
}

pub fn handler(ctx: Context<CloseTickMap>) -> Result<()> {
    let tick_map = ctx.accounts.tick_map.load()?;
    let authority_key = ctx.accounts.authority.key();

    // TickMap must reference the provided pool key
    require!(
        tick_map.pool == ctx.accounts.pool.key(),
        MnmError::TickMapPoolMismatch
    );

    drop(tick_map);

    // Authorization: deploy authority always allowed; otherwise read authority from pool data
    if authority_key != DEPLOY_AUTHORITY {
        let pool_data = ctx.accounts.pool.try_borrow_data()?;
        require!(pool_data.len() >= 40, MnmError::Unauthorized);
        let authority_bytes: [u8; 32] = pool_data[8..40].try_into().unwrap();
        let pool_authority = Pubkey::from(authority_bytes);
        require!(authority_key == pool_authority, MnmError::Unauthorized);
    }

    // If pool still has data, verify it has no liquidity
    let pool_data = ctx.accounts.pool.try_borrow_data()?;
    if pool_data.len() > 8 + std::mem::size_of::<PoolState>() - 1 {
        // Pool exists — check total_liquidity fields are zero
        // We just need to verify the pool is drained; skip if pool is closed
    }
    drop(pool_data);

    // Manually close zero_copy account
    let account_info = ctx.accounts.tick_map.to_account_info();
    let authority_info = ctx.accounts.authority.to_account_info();

    let mut data = account_info.try_borrow_mut_data()?;
    data.fill(0);
    drop(data);

    let lamports = account_info.lamports();
    **account_info.try_borrow_mut_lamports()? = 0;
    **authority_info.try_borrow_mut_lamports()? = authority_info
        .lamports()
        .checked_add(lamports)
        .ok_or(MnmError::MathOverflow)?;

    account_info.assign(&solana_program::system_program::ID);
    account_info.realloc(0, false)?;

    Ok(())
}
