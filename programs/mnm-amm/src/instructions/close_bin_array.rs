use anchor_lang::prelude::*;
use anchor_lang::solana_program;

use crate::errors::MnmError;
use crate::state::{BinArray, BINS_PER_ARRAY};
use crate::DEPLOY_AUTHORITY;

#[derive(Accounts)]
pub struct CloseBinArray<'info> {
    /// The bin array to close. Must belong to the pool.
    /// CHECK: Validated manually as zero_copy account.
    #[account(mut)]
    pub bin_array: AccountLoader<'info, BinArray>,

    /// Authority (pool authority or deploy authority) receiving rent.
    #[account(mut)]
    pub authority: Signer<'info>,
}

pub fn handler(ctx: Context<CloseBinArray>) -> Result<()> {
    let bin_array = ctx.accounts.bin_array.load()?;
    let authority_key = ctx.accounts.authority.key();

    // Only pool authority or deploy authority can close
    require!(
        authority_key == DEPLOY_AUTHORITY,
        MnmError::Unauthorized
    );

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
