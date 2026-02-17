//! Jupiter AMM Interface adapter for MnM DLMM.
//!
//! Implements the `jupiter_amm_interface::Amm` trait so Jupiter's routing
//! engine can discover MnM pools, get quotes, and build swap instructions.
//!
//! ## Architecture
//!
//! ```text
//! Jupiter Core
//!     ↓ Amm trait
//! mnm-jupiter-adapter (this crate)
//!     ↓ uses
//! mnm-amm-core (pure quote engine, no Solana deps)
//! ```
//!
//! ## How it works
//!
//! 1. Jupiter discovers MnM pool accounts by program owner
//! 2. `from_keyed_account` deserializes PoolState from raw account data
//! 3. `get_accounts_to_update` returns the BinArray PDAs around active bin
//! 4. `update` deserializes BinArray accounts for quote simulation
//! 5. `quote` runs the off-chain swap simulation via `amm-core`
//! 6. `get_swap_and_account_metas` builds the swap instruction accounts

mod pda;

use anyhow::{Result, anyhow};
use borsh::BorshSerialize;
use jupiter_amm_interface::{
    Amm, AccountMap, AmmContext, KeyedAccount, Quote, QuoteParams, SwapMode,
    SwapParams, SwapAndAccountMetas, Swap, try_get_account_data,
};
use mnm_amm_core::{
    quote::{QuoteInput, QuoteOutput, SwapDirection, simulate_swap_multi},
    state::{BinArray, PoolState, BINS_PER_ARRAY},
};
use rust_decimal::Decimal;
use solana_pubkey::{Pubkey, pubkey};
use solana_instruction::AccountMeta;

use pda::{find_tick_map, find_bin_array, find_vault_x, find_vault_y};

// ─── Constants ──────────────────────────────────────────────────────────────

/// MnM DLMM program ID (mainnet).
pub const MNM_PROGRAM_ID: Pubkey = pubkey!("MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5");

/// Anchor sighash for `global:swap`.
/// Pre-computed: SHA-256("global:swap")[0..8] = [248, 198, 158, 145, 225, 117, 135, 200]
#[allow(dead_code)]
const SWAP_DISCRIMINATOR: [u8; 8] = [0xf8, 0xc6, 0x9e, 0x91, 0xe1, 0x75, 0x87, 0xc8];

/// SPL Token program ID.
const SPL_TOKEN_PROGRAM: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

/// SPL Token-2022 program ID.
const SPL_TOKEN_2022_PROGRAM: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

/// Maximum number of BinArrays to request for quoting (active ± 1).
const BIN_ARRAYS_FOR_QUOTE: i32 = 1;

// ─── Swap instruction args ──────────────────────────────────────────────────

#[derive(Clone, Debug, BorshSerialize)]
#[allow(dead_code)]
struct SwapArgs {
    amount_in: u64,
    min_amount_out: u64,
    swap_x_to_y: bool,
}

// ─── MnM DLMM AMM ──────────────────────────────────────────────────────────

/// MnM DLMM pool adapter for Jupiter's routing engine.
#[derive(Clone)]
pub struct MnmDlmmAmm {
    /// Pool account address.
    key: Pubkey,
    /// Deserialized pool state (from initial `from_keyed_account`).
    pool: PoolState,
    /// Token X mint.
    mint_x: Pubkey,
    /// Token Y mint.
    mint_y: Pubkey,
    /// Token X vault PDA.
    vault_x: Pubkey,
    /// Token Y vault PDA.
    vault_y: Pubkey,
    /// Tick map PDA.
    tick_map: Pubkey,
    /// Token program for token X.
    token_program_x: Pubkey,
    /// Token program for token Y.
    token_program_y: Pubkey,
    /// BinArray PDAs we need for quoting.
    bin_array_keys: Vec<Pubkey>,
    /// Deserialized BinArrays (populated by `update`).
    bin_arrays: Vec<BinArray>,
    /// Whether the pool is paused.
    is_paused: bool,
}

impl MnmDlmmAmm {
    /// Convert a 32-byte array to a Pubkey.
    fn bytes_to_pubkey(bytes: &[u8; 32]) -> Pubkey {
        Pubkey::new_from_array(*bytes)
    }

    /// Compute BinArray PDAs around the active bin.
    fn compute_bin_array_keys(pool_key: &Pubkey, active_bin_id: i32) -> Vec<Pubkey> {
        let active_array_idx = active_bin_id.div_euclid(BINS_PER_ARRAY as i32);
        let mut keys = Vec::with_capacity((2 * BIN_ARRAYS_FOR_QUOTE + 1) as usize);
        for offset in -BIN_ARRAYS_FOR_QUOTE..=BIN_ARRAYS_FOR_QUOTE {
            let (pda, _) = find_bin_array(pool_key, active_array_idx + offset);
            keys.push(pda);
        }
        keys
    }

    /// Determine the token program for a given 32-byte pubkey from pool state.
    fn resolve_token_program(bytes: &[u8; 32]) -> Pubkey {
        let pk = Self::bytes_to_pubkey(bytes);
        if pk == SPL_TOKEN_2022_PROGRAM {
            SPL_TOKEN_2022_PROGRAM
        } else {
            SPL_TOKEN_PROGRAM
        }
    }
}

impl Amm for MnmDlmmAmm {
    fn from_keyed_account(keyed_account: &KeyedAccount, _amm_context: &AmmContext) -> Result<Self> {
        let data = &keyed_account.account.data;

        // Deserialize PoolState (skip 8-byte Anchor discriminator)
        let pool: PoolState = mnm_amm_core::state::deserialize(data)
            .ok_or_else(|| anyhow!("Failed to deserialize MnM PoolState (data len: {})", data.len()))?;

        let mint_x = Self::bytes_to_pubkey(&pool.token_mint_x);
        let mint_y = Self::bytes_to_pubkey(&pool.token_mint_y);

        let (vault_x, _) = find_vault_x(&keyed_account.key);
        let (vault_y, _) = find_vault_y(&keyed_account.key);
        let (tick_map, _) = find_tick_map(&keyed_account.key);

        let token_program_x = Self::resolve_token_program(&pool.token_program_x);
        let token_program_y = Self::resolve_token_program(&pool.token_program_y);

        let bin_array_keys = Self::compute_bin_array_keys(&keyed_account.key, pool.active_bin_id);

        let is_paused = pool.is_paused != 0;

        Ok(Self {
            key: keyed_account.key,
            pool,
            mint_x,
            mint_y,
            vault_x,
            vault_y,
            tick_map,
            token_program_x,
            token_program_y,
            bin_array_keys,
            bin_arrays: Vec::new(),
            is_paused,
        })
    }

    fn label(&self) -> String {
        "MnM DLMM".to_string()
    }

    fn program_id(&self) -> Pubkey {
        MNM_PROGRAM_ID
    }

    fn key(&self) -> Pubkey {
        self.key
    }

    fn get_reserve_mints(&self) -> Vec<Pubkey> {
        vec![self.mint_x, self.mint_y]
    }

    fn get_accounts_to_update(&self) -> Vec<Pubkey> {
        // Pool state + all BinArrays we need for quoting
        let mut accounts = Vec::with_capacity(1 + self.bin_array_keys.len());
        accounts.push(self.key); // Pool state itself (active bin may have moved)
        accounts.extend_from_slice(&self.bin_array_keys);
        accounts
    }

    fn update(&mut self, account_map: &AccountMap) -> Result<()> {
        // Update pool state (active bin may have shifted since creation)
        let pool_data = try_get_account_data(account_map, &self.key)?;
        if let Some(updated_pool) = mnm_amm_core::state::deserialize::<PoolState>(pool_data) {
            // If active bin moved, recompute BinArray keys
            if updated_pool.active_bin_id != self.pool.active_bin_id {
                self.bin_array_keys = Self::compute_bin_array_keys(&self.key, updated_pool.active_bin_id);
            }
            self.pool = updated_pool;
            self.is_paused = updated_pool.is_paused != 0;
        }

        // Deserialize BinArrays
        self.bin_arrays.clear();
        for ba_key in &self.bin_array_keys {
            if let Ok(ba_data) = try_get_account_data(account_map, ba_key) {
                if let Some(ba) = mnm_amm_core::state::deserialize::<BinArray>(ba_data) {
                    self.bin_arrays.push(ba);
                }
            }
            // Missing BinArrays are OK — pool may not have liquidity in those ranges
        }

        Ok(())
    }

    fn quote(&self, quote_params: &QuoteParams) -> Result<Quote> {
        if self.is_paused {
            return Err(anyhow!("MnM pool is paused"));
        }

        if quote_params.swap_mode == SwapMode::ExactOut {
            return Err(anyhow!("MnM DLMM does not support ExactOut mode"));
        }

        if self.bin_arrays.is_empty() {
            return Err(anyhow!("No BinArrays loaded — call update() first"));
        }

        // Determine swap direction
        let direction = if quote_params.input_mint == self.mint_x {
            SwapDirection::XtoY
        } else if quote_params.input_mint == self.mint_y {
            SwapDirection::YtoX
        } else {
            return Err(anyhow!(
                "Input mint {} doesn't match pool mints ({} or {})",
                quote_params.input_mint, self.mint_x, self.mint_y
            ));
        };

        let input = QuoteInput {
            amount_in: quote_params.amount,
            direction,
        };

        let ba_refs: Vec<&BinArray> = self.bin_arrays.iter().collect();
        let result: QuoteOutput = simulate_swap_multi(&self.pool, &ba_refs, &input)
            .ok_or_else(|| anyhow!("Swap simulation returned None"))?;

        if result.out_amount == 0 {
            return Err(anyhow!("No liquidity available for this swap"));
        }

        // Fee mint is always the input mint for MnM DLMM
        let fee_pct = Decimal::from_f64_retain(result.fee_pct)
            .unwrap_or(Decimal::ZERO);

        Ok(Quote {
            in_amount: result.in_amount,
            out_amount: result.out_amount,
            fee_amount: result.fee_amount,
            fee_mint: quote_params.input_mint,
            fee_pct,
        })
    }

    fn get_swap_and_account_metas(&self, swap_params: &SwapParams) -> Result<SwapAndAccountMetas> {
        let swap_x_to_y = swap_params.source_mint == self.mint_x;

        // Determine which BinArray to include in the instruction.
        // The on-chain program takes the BinArray containing the active bin.
        let active_array_idx = self.pool.active_bin_id.div_euclid(BINS_PER_ARRAY as i32);
        let (active_bin_array_pda, _) = find_bin_array(&self.key, active_array_idx);

        // Determine token programs based on swap direction
        let (token_program_in, token_program_out) = if swap_x_to_y {
            (self.token_program_x, self.token_program_y)
        } else {
            (self.token_program_y, self.token_program_x)
        };

        // Build account metas matching our on-chain swap instruction layout:
        //   0. pool          (mut)
        //   1. tick_map       (mut)
        //   2. bin_array      (mut)
        //   3. token_mint_x   (read)
        //   4. token_mint_y   (read)
        //   5. token_vault_x  (mut)
        //   6. token_vault_y  (mut)
        //   7. user_token_in  (mut)     ← source_token_account
        //   8. user_token_out (mut)     ← destination_token_account
        //   9. user           (signer)  ← token_transfer_authority
        //  10. token_program_in  (read)
        //  11. token_program_out (read)
        let account_metas = vec![
            AccountMeta::new(self.key, false),
            AccountMeta::new(self.tick_map, false),
            AccountMeta::new(active_bin_array_pda, false),
            AccountMeta::new_readonly(self.mint_x, false),
            AccountMeta::new_readonly(self.mint_y, false),
            AccountMeta::new(self.vault_x, false),
            AccountMeta::new(self.vault_y, false),
            AccountMeta::new(swap_params.source_token_account, false),
            AccountMeta::new(swap_params.destination_token_account, false),
            AccountMeta::new_readonly(swap_params.token_transfer_authority, true),
            AccountMeta::new_readonly(token_program_in, false),
            AccountMeta::new_readonly(token_program_out, false),
        ];

        // NOTE: When submitting to Jupiter, we'll need a `Swap::MnmDlmm` variant
        // added to their Swap enum. For now, use MeteoraDlmm as the closest match
        // since our instruction layout is similar. This MUST be updated in the PR.
        //
        // TODO(jupiter-pr): Add `MnmDlmm` variant to jupiter-amm-interface Swap enum
        Ok(SwapAndAccountMetas {
            swap: Swap::MeteoraDlmm,
            account_metas,
        })
    }

    fn has_dynamic_accounts(&self) -> bool {
        // BinArray accounts may change as the active bin moves
        true
    }

    fn supports_exact_out(&self) -> bool {
        false
    }

    fn clone_amm(&self) -> Box<dyn Amm + Send + Sync> {
        Box::new(self.clone())
    }

    fn get_accounts_len(&self) -> usize {
        12 // Our swap instruction uses exactly 12 accounts
    }

    fn is_active(&self) -> bool {
        !self.is_paused
    }
}

// ─── SingleProgramAmm helper ────────────────────────────────────────────────

use jupiter_amm_interface::{AmmLabel, SingleProgramAmm};

impl SingleProgramAmm for MnmDlmmAmm {
    const PROGRAM_ID: Pubkey = MNM_PROGRAM_ID;
    const LABEL: AmmLabel = "MnM DLMM";
}

// ─── Tests ──────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn test_bin_array_key_computation() {
        let pool_key = Pubkey::new_unique();
        // Active bin 892 → array index 892/64 = 13
        let keys = MnmDlmmAmm::compute_bin_array_keys(&pool_key, 892);
        assert_eq!(keys.len(), 3); // active-1, active, active+1
    }

    #[test]
    fn test_pda_derivation_consistency() {
        let pool = Pubkey::new_unique();
        let (tm1, _) = find_tick_map(&pool);
        let (tm2, _) = find_tick_map(&pool);
        assert_eq!(tm1, tm2);

        let (vx, _) = find_vault_x(&pool);
        let (vy, _) = find_vault_y(&pool);
        assert_ne!(vx, vy);

        let (ba0, _) = find_bin_array(&pool, 0);
        let (ba1, _) = find_bin_array(&pool, 1);
        assert_ne!(ba0, ba1);
    }

    #[test]
    fn test_resolve_token_program() {
        let spl = SPL_TOKEN_PROGRAM.to_bytes();
        assert_eq!(MnmDlmmAmm::resolve_token_program(&spl), SPL_TOKEN_PROGRAM);

        let t22 = SPL_TOKEN_2022_PROGRAM.to_bytes();
        assert_eq!(MnmDlmmAmm::resolve_token_program(&t22), SPL_TOKEN_2022_PROGRAM);

        // Random bytes → default to SPL Token
        let random = [42u8; 32];
        assert_eq!(MnmDlmmAmm::resolve_token_program(&random), SPL_TOKEN_PROGRAM);
    }
}
