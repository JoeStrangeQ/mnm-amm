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

    /// The pool this tick map belongs to (may already be closed/zeroed).
    /// CHECK: Validated via tick_map.pool field.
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

    // Authorization: deploy authority always allowed; otherwise check pool authority
    if authority_key != DEPLOY_AUTHORITY {
        let pool_info = ctx.accounts.pool.to_account_info();
        let pool_loader: AccountLoader<PoolState> =
            AccountLoader::try_from(&pool_info).map_err(|_| MnmError::Unauthorized)?;
        let pool = pool_loader.load().map_err(|_| MnmError::Unauthorized)?;
        require!(authority_key == pool.authority, MnmError::Unauthorized);
    }

    // Pool should be closed (0 lamports or empty data) — if pool still has data, verify it's empty
    let pool_info = ctx.accounts.pool.to_account_info();
    if pool_info.lamports() > 0 && pool_info.data_len() > 0 {
        // Pool still exists — check it has no liquidity (safe to close tick map)
        if let Ok(pool_loader) = AccountLoader::<PoolState>::try_from(&pool_info) {
            if let Ok(pool) = pool_loader.load() {
                require!(
                    pool.total_liquidity_x == 0 && pool.total_liquidity_y == 0,
                    MnmError::PoolNotEmpty
                );
            }
        }
    }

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
