//! PDA derivation for MnM DLMM accounts.
//!
//! Mirrors the on-chain PDA seeds exactly.

use solana_pubkey::Pubkey;
use super::MNM_PROGRAM_ID;

/// Derive the pool PDA from token mints and bin step.
#[allow(dead_code)]
pub fn find_pool_pda(mint_x: &Pubkey, mint_y: &Pubkey, bin_step: u16) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"pool", mint_x.as_ref(), mint_y.as_ref(), &bin_step.to_le_bytes()],
        &MNM_PROGRAM_ID,
    )
}

/// Derive the tick map PDA for a pool.
pub fn find_tick_map(pool: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"tick_map", pool.as_ref()],
        &MNM_PROGRAM_ID,
    )
}

/// Derive a BinArray PDA for a pool at a given array index.
pub fn find_bin_array(pool: &Pubkey, index: i32) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"bin_array", pool.as_ref(), &index.to_le_bytes()],
        &MNM_PROGRAM_ID,
    )
}

/// Derive the token X vault PDA.
pub fn find_vault_x(pool: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"vault_x", pool.as_ref()],
        &MNM_PROGRAM_ID,
    )
}

/// Derive the token Y vault PDA.
pub fn find_vault_y(pool: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"vault_y", pool.as_ref()],
        &MNM_PROGRAM_ID,
    )
}
