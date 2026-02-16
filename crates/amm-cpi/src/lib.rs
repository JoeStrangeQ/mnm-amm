//! MnM DLMM CPI interface.
//!
//! Provides instruction builders for other Solana programs to CPI
//! into MnM's swap instruction. No Anchor dependency.

use borsh::BorshSerialize;
use solana_program::{
    instruction::{AccountMeta, Instruction},
    pubkey::Pubkey,
    pubkey,
};

/// MnM AMM Program ID.
/// Mainnet program ID. For devnet use AZT6LbAaaGMZsr7WXVGey5NuNskZzqjuzp66S5fFfdMo.
pub const PROGRAM_ID: Pubkey = pubkey!("MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5");

// ─── PDA derivation ─────────────────────────────────────────────────────────

pub fn find_pool(mint_x: &Pubkey, mint_y: &Pubkey, bin_step: u16) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"pool", mint_x.as_ref(), mint_y.as_ref(), &bin_step.to_le_bytes()],
        &PROGRAM_ID,
    )
}

pub fn find_tick_map(pool: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"tick_map", pool.as_ref()], &PROGRAM_ID)
}

pub fn find_bin_array(pool: &Pubkey, index: i32) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"bin_array", pool.as_ref(), &index.to_le_bytes()],
        &PROGRAM_ID,
    )
}

pub fn find_vault_x(pool: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"vault_x", pool.as_ref()], &PROGRAM_ID)
}

pub fn find_vault_y(pool: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"vault_y", pool.as_ref()], &PROGRAM_ID)
}

// ─── Swap instruction builder ───────────────────────────────────────────────

/// Arguments for the swap instruction.
#[derive(Clone, Debug, BorshSerialize)]
pub struct SwapArgs {
    pub amount_in: u64,
    pub min_amount_out: u64,
    pub swap_x_to_y: bool,
}

/// Accounts required for the swap instruction.
pub struct SwapAccounts {
    pub pool: Pubkey,
    pub tick_map: Pubkey,
    pub bin_array: Pubkey,
    pub token_mint_x: Pubkey,
    pub token_mint_y: Pubkey,
    pub token_vault_x: Pubkey,
    pub token_vault_y: Pubkey,
    pub user_token_in: Pubkey,
    pub user_token_out: Pubkey,
    pub user: Pubkey,
    pub token_program_in: Pubkey,
    pub token_program_out: Pubkey,
}

/// Anchor sighash for "global:swap".
fn swap_discriminator() -> [u8; 8] {
    // Pre-computed SHA-256("global:swap")[0..8]
    // Verified against Anchor's IDL generation.
    let hash = solana_program::hash::hash(b"global:swap");
    let mut disc = [0u8; 8];
    disc.copy_from_slice(&hash.to_bytes()[..8]);
    disc
}

/// Build a MnM swap instruction for CPI.
pub fn swap_instruction(accounts: &SwapAccounts, args: &SwapArgs) -> Instruction {
    let mut data = Vec::with_capacity(8 + 17);
    data.extend_from_slice(&swap_discriminator());
    args.serialize(&mut data).unwrap();

    Instruction {
        program_id: PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(accounts.pool, false),
            AccountMeta::new(accounts.tick_map, false),
            AccountMeta::new(accounts.bin_array, false),
            AccountMeta::new_readonly(accounts.token_mint_x, false),
            AccountMeta::new_readonly(accounts.token_mint_y, false),
            AccountMeta::new(accounts.token_vault_x, false),
            AccountMeta::new(accounts.token_vault_y, false),
            AccountMeta::new(accounts.user_token_in, false),
            AccountMeta::new(accounts.user_token_out, false),
            AccountMeta::new_readonly(accounts.user, true),
            AccountMeta::new_readonly(accounts.token_program_in, false),
            AccountMeta::new_readonly(accounts.token_program_out, false),
        ],
        data,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pda_derivation() {
        let mx = Pubkey::new_unique();
        let my = Pubkey::new_unique();
        let (pool, _) = find_pool(&mx, &my, 10);
        let (tm, _) = find_tick_map(&pool);
        let (ba, _) = find_bin_array(&pool, 0);
        let (vx, _) = find_vault_x(&pool);
        let (vy, _) = find_vault_y(&pool);
        assert_ne!(pool, tm);
        assert_ne!(vx, vy);
        let _ = ba;
    }

    #[test]
    fn swap_ix_data_length() {
        let accounts = SwapAccounts {
            pool: Pubkey::new_unique(),
            tick_map: Pubkey::new_unique(),
            bin_array: Pubkey::new_unique(),
            token_mint_x: Pubkey::new_unique(),
            token_mint_y: Pubkey::new_unique(),
            token_vault_x: Pubkey::new_unique(),
            token_vault_y: Pubkey::new_unique(),
            user_token_in: Pubkey::new_unique(),
            user_token_out: Pubkey::new_unique(),
            user: Pubkey::new_unique(),
            token_program_in: Pubkey::new_unique(),
            token_program_out: Pubkey::new_unique(),
        };
        let args = SwapArgs { amount_in: 1000, min_amount_out: 900, swap_x_to_y: true };
        let ix = swap_instruction(&accounts, &args);
        assert_eq!(ix.accounts.len(), 12);
        assert_eq!(ix.data.len(), 8 + 8 + 8 + 1); // disc + u64 + u64 + bool
    }
}
