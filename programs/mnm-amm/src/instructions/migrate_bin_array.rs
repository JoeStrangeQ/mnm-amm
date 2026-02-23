use anchor_lang::prelude::*;

use crate::errors::MnmError;
use crate::state::{PoolState, BINS_PER_ARRAY};

/// Old Bin size (before total_shares): 8+8+16+16+8+8 = 64 bytes
const OLD_BIN_SIZE: usize = 64;
/// New Bin size (with total_shares + padding): 64 + 8 + 8 = 80 bytes
const NEW_BIN_SIZE: usize = 80;

/// Old BinArray size: 32+4+1+3 + 64*64 + 8 + 56 = 4200
const OLD_BIN_ARRAY_SIZE: usize = 4200;
/// New BinArray size: 32+4+1+3 + 64*80 + 8 + 56 = 5224
const NEW_BIN_ARRAY_SIZE: usize = 5224;

/// Offset where bins[] starts in BinArray (pool:32 + index:4 + bump:1 + padding:3 = 40)
const BINS_OFFSET: usize = 40;

/// Account discriminator size for Anchor zero_copy accounts.
const DISCRIMINATOR_SIZE: usize = 8;

/// Accounts required to migrate a BinArray to the new layout with per-bin total_shares.
#[derive(Accounts)]
pub struct MigrateBinArray<'info> {
    /// Pool that owns this bin array. Used for authority validation.
    pub pool: AccountLoader<'info, PoolState>,

    /// The BinArray account to migrate from old (64-byte bins) to new (80-byte bins) layout.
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

    /// The signer authorized to run migrations (pool authority or deploy authority).
    #[account(
        mut,
        constraint = {
            let pool_data = pool.load()?;
            pool_data.authority == authority.key()
            // Also accept if authority is the deploy key (checked by Solana's
            // program upgrade mechanism — if you can deploy, you can migrate)
            || authority.key() == crate::DEPLOY_AUTHORITY
        } @ MnmError::Unauthorized,
    )]
    pub authority: Signer<'info>,

    /// Solana system program for rent transfer.
    pub system_program: Program<'info, System>,
}

/// Migrate a BinArray to the new layout with per-bin total_shares (authority only).
pub fn handler(ctx: Context<MigrateBinArray>) -> Result<()> {
    let bin_array_info = &ctx.accounts.bin_array;
    let current_data_len = bin_array_info.data_len();
    let old_total = DISCRIMINATOR_SIZE + OLD_BIN_ARRAY_SIZE;
    let new_total = DISCRIMINATOR_SIZE + NEW_BIN_ARRAY_SIZE;

    // Only migrate if at the old size (not already migrated)
    require!(current_data_len == old_total, MnmError::AlreadyInitialized);

    // Step 1: Read trailing fields FIRST (active_bins:8 + _reserved:56 = 64 bytes)
    // These will be overwritten when we expand bins, so save them.
    let mut trailing = [0u8; 64];
    {
        let data = bin_array_info.try_borrow_data()?;
        let trailing_start = DISCRIMINATOR_SIZE + BINS_OFFSET + BINS_PER_ARRAY * OLD_BIN_SIZE;
        trailing.copy_from_slice(&data[trailing_start..trailing_start + 64]);
    }

    // Step 2: Reallocate to new size
    bin_array_info.resize(new_total)?;

    // Step 3: Transfer additional rent if needed
    let rent = Rent::get()?;
    let new_minimum_balance = rent.minimum_balance(new_total);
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

    // Step 4: Expand bins from 64-byte to 80-byte layout IN-PLACE.
    // Process from LAST bin to FIRST to avoid overwriting unread data
    // (new offsets are always >= old offsets, so going backwards is safe).
    {
        let mut data = bin_array_info.try_borrow_mut_data()?;
        let bins_start = DISCRIMINATOR_SIZE + BINS_OFFSET;

        for i in (0..BINS_PER_ARRAY).rev() {
            let old_offset = bins_start + i * OLD_BIN_SIZE;
            let new_offset = bins_start + i * NEW_BIN_SIZE;

            // Read old bin data (64 bytes) — use a small stack buffer per bin
            let mut old_bin = [0u8; OLD_BIN_SIZE];
            old_bin.copy_from_slice(&data[old_offset..old_offset + OLD_BIN_SIZE]);

            // Compute total_shares = liquidity_x + liquidity_y
            let liq_x = u64::from_le_bytes(old_bin[0..8].try_into().unwrap());
            let liq_y = u64::from_le_bytes(old_bin[8..16].try_into().unwrap());
            let total_shares = liq_x.saturating_add(liq_y);

            // Write expanded bin at new offset
            data[new_offset..new_offset + OLD_BIN_SIZE].copy_from_slice(&old_bin);
            data[new_offset + OLD_BIN_SIZE..new_offset + OLD_BIN_SIZE + 8]
                .copy_from_slice(&total_shares.to_le_bytes());
            data[new_offset + OLD_BIN_SIZE + 8..new_offset + NEW_BIN_SIZE]
                .copy_from_slice(&0u64.to_le_bytes());
        }

        // Step 5: Write trailing fields at new offset
        let new_trailing_start = bins_start + BINS_PER_ARRAY * NEW_BIN_SIZE;
        data[new_trailing_start..new_trailing_start + 64].copy_from_slice(&trailing);
    }

    msg!("Migrated BinArray to v2 (72-byte bins with total_shares)");
    Ok(())
}
