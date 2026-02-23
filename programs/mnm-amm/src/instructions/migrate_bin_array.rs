use anchor_lang::prelude::*;

use crate::errors::MnmError;
use crate::state::{BinArray, BINS_PER_ARRAY, PoolState};

/// New BinArray size after adding total_shares (u64) to each Bin.
/// 32 (pool) + 4 (index) + 1 (bump) + 3 (padding) + 64*72 (bins) + 8 (active_bins) + 56 (reserved) = 4712
const NEW_BIN_ARRAY_SIZE: usize = 4712;

/// Account discriminator size for Anchor zero_copy accounts.
const DISCRIMINATOR_SIZE: usize = 8;

#[derive(Accounts)]
pub struct MigrateBinArray<'info> {
    #[account(
        constraint = pool.load()?.authority == authority.key() @ MnmError::Unauthorized,
    )]
    pub pool: AccountLoader<'info, PoolState>,

    /// The BinArray account to migrate. Must belong to this pool.
    /// CHECK: We manually validate and reallocate this account.
    #[account(
        mut,
        constraint = {
            let data = bin_array.try_borrow_data()?;
            // Validate it's a BinArray by checking pool key at offset 8 (after discriminator)
            data.len() >= DISCRIMINATOR_SIZE + 32 &&
            data[DISCRIMINATOR_SIZE..DISCRIMINATOR_SIZE + 32] == pool.key().to_bytes()
        } @ MnmError::InvalidBinArrayIndex,
    )]
    pub bin_array: AccountInfo<'info>,

    #[account(mut)]
    pub authority: Signer<'info>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<MigrateBinArray>) -> Result<()> {
    let bin_array_info = &ctx.accounts.bin_array;
    let current_len = bin_array_info.data_len();
    let new_len = DISCRIMINATOR_SIZE + NEW_BIN_ARRAY_SIZE;

    // Only migrate if not already at the new size
    require!(current_len < new_len, MnmError::AlreadyInitialized);

    // Reallocate the account to the new size
    bin_array_info.realloc(new_len, false)?;

    // Transfer additional rent if needed
    let rent = Rent::get()?;
    let new_minimum_balance = rent.minimum_balance(new_len);
    let current_lamports = bin_array_info.lamports();
    if current_lamports < new_minimum_balance {
        let diff = new_minimum_balance - current_lamports;
        anchor_lang::system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                anchor_lang::system_program::Transfer {
                    from: ctx.accounts.authority.to_account_info(),
                    to: bin_array_info.clone(),
                },
            ),
            diff,
        )?;
    }

    // Now load the bin array with the new layout and initialize total_shares
    // The account now has the new size, so we can load it as BinArray
    let bin_array_loader: AccountLoader<BinArray> =
        AccountLoader::try_from(&bin_array_info)?;
    let mut bin_array = bin_array_loader.load_mut()?;

    for i in 0..BINS_PER_ARRAY {
        // Initialize total_shares as liquidity_x + liquidity_y (single-LP assumption)
        bin_array.bins[i].total_shares = bin_array.bins[i]
            .liquidity_x
            .saturating_add(bin_array.bins[i].liquidity_y);
    }

    Ok(())
}
