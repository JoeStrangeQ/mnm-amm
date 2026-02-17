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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pda_deterministic() {
        let mx = Pubkey::new_unique();
        let my = Pubkey::new_unique();
        let (pool1, bump1) = find_pool_pda(&mx, &my, 10);
        let (pool2, bump2) = find_pool_pda(&mx, &my, 10);
        assert_eq!(pool1, pool2);
        assert_eq!(bump1, bump2);

        // Different bin step → different pool
        let (pool3, _) = find_pool_pda(&mx, &my, 50);
        assert_ne!(pool1, pool3);
    }

    #[test]
    fn vault_pdas_differ() {
        let pool = Pubkey::new_unique();
        let (vx, _) = find_vault_x(&pool);
        let (vy, _) = find_vault_y(&pool);
        assert_ne!(vx, vy);
    }

    #[test]
    fn bin_array_pdas_differ_by_index() {
        let pool = Pubkey::new_unique();
        let (ba0, _) = find_bin_array(&pool, 0);
        let (ba1, _) = find_bin_array(&pool, 1);
        let (ba_neg, _) = find_bin_array(&pool, -1);
        assert_ne!(ba0, ba1);
        assert_ne!(ba0, ba_neg);
    }
}
