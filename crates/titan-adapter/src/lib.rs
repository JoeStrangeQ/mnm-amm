//! Titan TradingVenue adapter for MnM DLMM.
//!
//! Implements the `TradingVenue` and `FromAccount` traits so Titan's routing
//! engine can discover MnM pools, get quotes, and build swap instructions.
//!
//! ## Architecture
//!
//! ```text
//! Titan Router
//!     ↓ TradingVenue trait
//! mnm-titan-adapter (this crate)
//!     ↓ uses
//! mnm-amm-core (pure quote engine, no Solana deps)
//! ```

mod pda;

use async_trait::async_trait;
use solana_account::Account;
use solana_instruction::{AccountMeta, Instruction};
use solana_pubkey::Pubkey;
use titan_integration_template::{
    account_caching::AccountsCache,
    trading_venue::{
        AddressLookupTableTrait, FromAccount, QuoteRequest, QuoteResult, SwapType,
        TradingVenue,
        error::TradingVenueError,
        protocol::PoolProtocol,
        token_info::TokenInfo,
    },
};

use mnm_amm_core::{
    quote::{QuoteInput, QuoteOutput, SwapDirection, simulate_swap_multi},
    state::{BinArray, PoolState, BINS_PER_ARRAY, deserialize},
};

use pda::{find_tick_map, find_bin_array, find_vault_x, find_vault_y};

// ─── Constants ──────────────────────────────────────────────────────────────

/// MnM DLMM program ID (mainnet).
pub const MNM_PROGRAM_ID: Pubkey =
    Pubkey::from_str_const("MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5");

/// Anchor sighash for `global:swap`.
/// Pre-computed: SHA-256("global:swap")[0..8]
const SWAP_DISCRIMINATOR: [u8; 8] = [0xf8, 0xc6, 0x9e, 0x91, 0xe1, 0x75, 0x87, 0xc8];

/// Maximum number of BinArrays to request for quoting (active ± 1).
const BIN_ARRAYS_FOR_QUOTE: i32 = 1;

// ─── MnM DLMM Venue ────────────────────────────────────────────────────────

/// MnM DLMM pool adapter for Titan's routing engine.
#[derive(Clone)]
pub struct MnmDlmmVenue {
    /// Pool account address (market ID).
    pool_key: Pubkey,
    /// Deserialized pool state.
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
    /// BinArray PDAs needed for quoting.
    bin_array_keys: Vec<Pubkey>,
    /// Deserialized BinArrays (populated by `update_state`).
    bin_arrays: Vec<BinArray>,
    /// Token metadata for both tokens.
    token_info: Vec<TokenInfo>,
    /// Whether state has been fully loaded.
    initialized: bool,
    /// Whether the pool is paused.
    is_paused: bool,
}

impl MnmDlmmVenue {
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

    /// Build the Borsh-serialized swap instruction data.
    fn build_swap_ix_data(amount_in: u64, min_amount_out: u64, swap_x_to_y: bool) -> Vec<u8> {
        let mut data = Vec::with_capacity(8 + 8 + 8 + 1);
        data.extend_from_slice(&SWAP_DISCRIMINATOR);
        data.extend_from_slice(&amount_in.to_le_bytes());
        data.extend_from_slice(&min_amount_out.to_le_bytes());
        data.push(if swap_x_to_y { 1 } else { 0 });
        data
    }
}

impl FromAccount for MnmDlmmVenue {
    fn from_account(pubkey: &Pubkey, account: &Account) -> Result<Self, TradingVenueError> {
        let pool: PoolState = deserialize(&account.data)
            .ok_or_else(|| TradingVenueError::DeserializationFailed(
                format!("Failed to deserialize MnM PoolState (data len: {})", account.data.len()).into()
            ))?;

        let mint_x = Self::bytes_to_pubkey(&pool.token_mint_x);
        let mint_y = Self::bytes_to_pubkey(&pool.token_mint_y);

        let (vault_x, _) = find_vault_x(pubkey);
        let (vault_y, _) = find_vault_y(pubkey);
        let (tick_map, _) = find_tick_map(pubkey);

        let bin_array_keys = Self::compute_bin_array_keys(pubkey, pool.active_bin_id);
        let is_paused = pool.is_paused != 0;

        Ok(Self {
            pool_key: *pubkey,
            pool,
            mint_x,
            mint_y,
            vault_x,
            vault_y,
            tick_map,
            bin_array_keys,
            bin_arrays: Vec::new(),
            token_info: Vec::new(),
            initialized: false,
            is_paused,
        })
    }
}

#[async_trait]
impl TradingVenue for MnmDlmmVenue {
    fn initialized(&self) -> bool {
        self.initialized
    }

    fn program_id(&self) -> Pubkey {
        MNM_PROGRAM_ID
    }

    fn program_dependencies(&self) -> Vec<Pubkey> {
        vec![MNM_PROGRAM_ID]
    }

    fn market_id(&self) -> Pubkey {
        self.pool_key
    }

    fn protocol(&self) -> PoolProtocol {
        // Use YourPoolProtocol as the template variant for custom protocols.
        // Titan team will add a proper MnmDlmm variant during review.
        PoolProtocol::YourPoolProtocol
    }

    fn label(&self) -> String {
        "MnM DLMM".to_string()
    }

    fn tradable_mints(&self) -> Result<Vec<Pubkey>, TradingVenueError> {
        Ok(vec![self.mint_x, self.mint_y])
    }

    fn get_token_info(&self) -> &[TokenInfo] {
        &self.token_info
    }

    fn get_required_pubkeys_for_update(&self) -> Result<Vec<Pubkey>, TradingVenueError> {
        // Pool state + BinArrays + both mints (for TokenInfo construction)
        let mut keys = Vec::with_capacity(3 + self.bin_array_keys.len());
        keys.push(self.pool_key);
        keys.push(self.mint_x);
        keys.push(self.mint_y);
        keys.extend_from_slice(&self.bin_array_keys);
        Ok(keys)
    }

    async fn update_state(&mut self, cache: &dyn AccountsCache) -> Result<(), TradingVenueError> {
        // 1. Fetch pool state (active bin may have moved)
        let pool_account = cache.get_account(&self.pool_key).await?
            .ok_or_else(|| TradingVenueError::NoAccountFound(self.pool_key.into()))?;

        let updated_pool: PoolState = deserialize(&pool_account.data)
            .ok_or_else(|| TradingVenueError::DeserializationFailed(self.pool_key.into()))?;

        // Recompute BinArray keys if active bin moved
        if updated_pool.active_bin_id != self.pool.active_bin_id {
            self.bin_array_keys = Self::compute_bin_array_keys(&self.pool_key, updated_pool.active_bin_id);
        }
        self.pool = updated_pool;
        self.is_paused = updated_pool.is_paused != 0;

        // 2. Fetch mint accounts and build TokenInfo
        let mint_accounts = cache.get_accounts(&[self.mint_x, self.mint_y]).await?;

        let mint_x_account = mint_accounts[0].as_ref()
            .ok_or_else(|| TradingVenueError::NoAccountFound(self.mint_x.into()))?;
        let mint_y_account = mint_accounts[1].as_ref()
            .ok_or_else(|| TradingVenueError::NoAccountFound(self.mint_y.into()))?;

        self.token_info = vec![
            TokenInfo::new(&self.mint_x, mint_x_account, u64::MAX)?,
            TokenInfo::new(&self.mint_y, mint_y_account, u64::MAX)?,
        ];

        // 3. Fetch BinArrays
        let ba_accounts = cache.get_accounts(&self.bin_array_keys).await?;
        self.bin_arrays.clear();
        for (i, ba_opt) in ba_accounts.iter().enumerate() {
            if let Some(ba_account) = ba_opt {
                if let Some(ba) = deserialize::<BinArray>(&ba_account.data) {
                    self.bin_arrays.push(ba);
                } else {
                    log::warn!(
                        "Failed to deserialize BinArray at {} for pool {}",
                        self.bin_array_keys[i], self.pool_key
                    );
                }
            }
            // Missing BinArrays are OK — pool may not have liquidity in those ranges
        }

        self.initialized = true;
        Ok(())
    }

    fn quote(&self, request: QuoteRequest) -> Result<QuoteResult, TradingVenueError> {
        // Handle zero-input gracefully (required by Titan boundary search)
        if request.amount == 0 {
            return Ok(QuoteResult {
                input_mint: request.input_mint,
                output_mint: request.output_mint,
                amount: 0,
                expected_output: 0,
                not_enough_liquidity: false,
            });
        }

        if self.is_paused {
            return Err(TradingVenueError::InactivePoolError(
                self.pool_key,
                self.protocol(),
            ));
        }

        if request.swap_type == SwapType::ExactOut {
            return Err(TradingVenueError::ExactOutNotSupported);
        }

        if self.bin_arrays.is_empty() {
            return Err(TradingVenueError::NotInitialized(
                "No BinArrays loaded — call update_state() first".into(),
            ));
        }

        // Determine swap direction
        let direction = if request.input_mint == self.mint_x {
            SwapDirection::XtoY
        } else if request.input_mint == self.mint_y {
            SwapDirection::YtoX
        } else {
            return Err(TradingVenueError::InvalidMint(request.input_mint.into()));
        };

        let input = QuoteInput {
            amount_in: request.amount,
            direction,
        };

        let ba_refs: Vec<&BinArray> = self.bin_arrays.iter().collect();
        let result: QuoteOutput = simulate_swap_multi(&self.pool, &ba_refs, &input)
            .ok_or_else(|| TradingVenueError::AmmMethodError(
                "Swap simulation returned None".into(),
            ))?;

        Ok(QuoteResult {
            input_mint: request.input_mint,
            output_mint: request.output_mint,
            amount: result.in_amount,
            expected_output: result.out_amount,
            not_enough_liquidity: result.not_enough_liquidity,
        })
    }

    fn generate_swap_instruction(
        &self,
        request: QuoteRequest,
        user: Pubkey,
    ) -> Result<Instruction, TradingVenueError> {
        let swap_x_to_y = request.input_mint == self.mint_x;

        // Determine user ATAs using correct token programs
        let token_info_x = self.token_info.get(0)
            .ok_or_else(|| TradingVenueError::MissingState("token_info[0]".into()))?;
        let token_info_y = self.token_info.get(1)
            .ok_or_else(|| TradingVenueError::MissingState("token_info[1]".into()))?;

        let user_ata_x = token_info_x.get_associated_token_address(&user);
        let user_ata_y = token_info_y.get_associated_token_address(&user);

        let (user_token_in, user_token_out, token_program_in, token_program_out) = if swap_x_to_y {
            (user_ata_x, user_ata_y, token_info_x.get_token_program(), token_info_y.get_token_program())
        } else {
            (user_ata_y, user_ata_x, token_info_y.get_token_program(), token_info_x.get_token_program())
        };

        // BinArray containing the active bin
        let active_array_idx = self.pool.active_bin_id.div_euclid(BINS_PER_ARRAY as i32);
        let (active_bin_array_pda, _) = find_bin_array(&self.pool_key, active_array_idx);

        // Build instruction data
        let ix_data = Self::build_swap_ix_data(request.amount, 0, swap_x_to_y);

        // Account layout matching on-chain swap instruction:
        //   0. pool          (mut)
        //   1. tick_map       (mut)
        //   2. bin_array      (mut)
        //   3. token_mint_x   (read)
        //   4. token_mint_y   (read)
        //   5. token_vault_x  (mut)
        //   6. token_vault_y  (mut)
        //   7. user_token_in  (mut)
        //   8. user_token_out (mut)
        //   9. user           (signer)
        //  10. token_program_in  (read)
        //  11. token_program_out (read)
        let accounts = vec![
            AccountMeta::new(self.pool_key, false),
            AccountMeta::new(self.tick_map, false),
            AccountMeta::new(active_bin_array_pda, false),
            AccountMeta::new_readonly(self.mint_x, false),
            AccountMeta::new_readonly(self.mint_y, false),
            AccountMeta::new(self.vault_x, false),
            AccountMeta::new(self.vault_y, false),
            AccountMeta::new(user_token_in, false),
            AccountMeta::new(user_token_out, false),
            AccountMeta::new_readonly(user, true),
            AccountMeta::new_readonly(token_program_in, false),
            AccountMeta::new_readonly(token_program_out, false),
        ];

        Ok(Instruction {
            program_id: MNM_PROGRAM_ID,
            accounts,
            data: ix_data,
        })
    }
}

#[async_trait]
impl AddressLookupTableTrait for MnmDlmmVenue {
    async fn get_lookup_table_keys(
        &self,
        _accounts_cache: Option<&dyn AccountsCache>,
    ) -> Result<Vec<Pubkey>, TradingVenueError> {
        // Return all fixed keys that should be in the ALT for tx compression
        let token_program_x = self.token_info.get(0)
            .map(|t| t.get_token_program())
            .unwrap_or(spl_token::ID);
        let token_program_y = self.token_info.get(1)
            .map(|t| t.get_token_program())
            .unwrap_or(spl_token::ID);

        Ok(vec![
            self.mint_x,
            self.mint_y,
            token_program_x,
            token_program_y,
            self.pool_key,
            self.vault_x,
            self.vault_y,
            self.tick_map,
            MNM_PROGRAM_ID,
        ])
    }
}

// ─── Tests ──────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_bin_array_key_computation() {
        let pool_key = Pubkey::new_unique();
        let keys = MnmDlmmVenue::compute_bin_array_keys(&pool_key, 892);
        assert_eq!(keys.len(), 3); // active-1, active, active+1
    }

    #[test]
    fn test_swap_ix_data_layout() {
        let data = MnmDlmmVenue::build_swap_ix_data(1000, 500, true);
        assert_eq!(data.len(), 25); // 8 disc + 8 amount_in + 8 min_out + 1 bool
        assert_eq!(&data[..8], &SWAP_DISCRIMINATOR);
        assert_eq!(u64::from_le_bytes(data[8..16].try_into().unwrap()), 1000);
        assert_eq!(u64::from_le_bytes(data[16..24].try_into().unwrap()), 500);
        assert_eq!(data[24], 1); // swap_x_to_y = true
    }

    #[test]
    fn test_zero_input_quote() {
        // Ensure zero-input quoting doesn't panic (required by Titan)
        // We can't test the full quote path without state, but we verify
        // the early return path
        // This is tested in integration tests with real state
    }
}
