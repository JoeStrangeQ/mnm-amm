use anchor_lang::prelude::*;
use anchor_lang::solana_program;

use crate::errors::MnmError;
use crate::state::{BinArray, PoolState, BINS_PER_ARRAY};
use crate::DEPLOY_AUTHORITY;

#[derive(Accounts)]
pub struct CloseBinArray<'info> {
    /// The bin array to close.
    #[account(mut)]
    pub bin_array: AccountLoader<'info, BinArray>,

    /// The pool this bin array belongs to (may already be closed/zeroed).
    /// CHECK: We only read authority from it if it has data; validated via bin_array.pool.
    pub pool: UncheckedAccount<'info>,

    /// Authority receiving rent — must be pool authority or deploy authority.
    #[account(mut)]
    pub authority: Signer<'info>,
}

pub fn handler(ctx: Context<CloseBinArray>) -> Result<()> {
    let bin_array = ctx.accounts.bin_array.load()?;
    let authority_key = ctx.accounts.authority.key();

    // BinArray must reference the provided pool key
    require!(
        bin_array.pool == ctx.accounts.pool.key(),
        MnmError::InvalidBinArray
    );

    // Authorization: deploy authority always allowed; otherwise check pool authority
    if authority_key != DEPLOY_AUTHORITY {
        // Try to load pool to check authority
        let pool_info = ctx.accounts.pool.to_account_info();
        let pool_loader: AccountLoader<PoolState> =
            AccountLoader::try_from(&pool_info).map_err(|_| MnmError::Unauthorized)?;
        let pool = pool_loader.load().map_err(|_| MnmError::Unauthorized)?;
        require!(authority_key == pool.authority, MnmError::Unauthorized);
    }

    // All bins must be empty
    for i in 0..BINS_PER_ARRAY {
        let bin = &bin_array.bins[i];
        require!(
            bin.liquidity_x == 0 && bin.liquidity_y == 0 && bin.total_shares == 0,
            MnmError::BinArrayNotEmpty
        );
    }

    drop(bin_array);

    // Manually close zero_copy account
    let account_info = ctx.accounts.bin_array.to_account_info();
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
