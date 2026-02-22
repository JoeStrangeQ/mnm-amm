#[cfg(test)]
mod simulations {
    //! Quoting simulation tests for MnM DLMM via LiteSVM.
    //!
    //! Verifies:
    //! - Off-chain quote matches on-chain execution at boundaries
    //! - Random log-uniform samples also match simulated execution
    //! - Quoting is monotone
    //! - Quoting speed < 0.1ms per quote

    use litesvm::LiteSVM;
    use rand::Rng;
    use rstest::rstest;

    use solana_account::Account;
    use solana_account::ReadableAccount;
    use solana_account::WritableAccount;
    use solana_client::nonblocking::rpc_client::RpcClient;
    use solana_compute_budget::compute_budget::ComputeBudget;
    use solana_program::native_token::LAMPORTS_PER_SOL;
    use solana_program_pack::Pack;
    use solana_pubkey::Pubkey;
    use solana_sdk::signature::Keypair;
    use solana_sdk::signer::Signer;
    use solana_sysvar::clock::{self, Clock};
    use solana_sdk::transaction::Transaction;
    use std::str::FromStr;
    use std::time::Instant;

    use spl_associated_token_account::get_associated_token_address_with_program_id;
    use spl_token::state::{Account as TokenAccount, AccountState};

    use std::env;

    use titan_integration_template::trading_venue::SwapType;
    use titan_integration_template::{
        account_caching::AccountsCache,
        trading_venue::QuoteRequest,
    };
    use titan_integration_template::{
        account_caching::rpc_cache::RpcClientCache,
        trading_venue::{FromAccount, TradingVenue, error::TradingVenueError},
    };

    use mnm_titan_adapter::{MnmDlmmVenue, MNM_PROGRAM_ID};

    fn init_test_logger() {
        let _ = env_logger::builder().is_test(true).try_init();
    }

    /// Setup LiteSVM with MnM program loaded.
    pub fn setup_litesvm() -> (LiteSVM, Keypair) {
        let mut litesvm = LiteSVM::new()
            .with_compute_budget(ComputeBudget {
                compute_unit_limit: 1_400_000,
                ..Default::default()
            })
            .with_blockhash_check(false)
            .with_sigverify(false)
            .with_transaction_history(0);

        // Load MnM DLMM program
        litesvm
            .add_program_from_file(
                MNM_PROGRAM_ID,
                "../../target/deploy/mnm_amm.so",
            )
            .expect("Failed to load MnM program binary");

        // Create funded user wallet
        let keypair = Keypair::new();
        let account = Account {
            lamports: 10_000 * LAMPORTS_PER_SOL,
            data: vec![],
            owner: solana_sdk::system_program::id(),
            executable: false,
            rent_epoch: 0,
        };
        litesvm
            .set_account(keypair.pubkey(), account.into())
            .unwrap();

        (litesvm, keypair)
    }

    /// Simulate a swap using LiteSVM and return the output amount.
    async fn sim_quote_request(
        venue: &dyn TradingVenue,
        cache: &dyn AccountsCache,
        request: QuoteRequest,
        litesvm: &mut LiteSVM,
        keypair: &Keypair,
    ) -> u64 {
        let tradable_mints = venue.get_token_info();

        let idx_0 = tradable_mints
            .iter()
            .position(|x| x.pubkey == request.input_mint)
            .unwrap();
        let idx_1 = (idx_0 + 1) % 2;

        let (token_a, token_a_program) = (
            tradable_mints[idx_0].pubkey,
            tradable_mints[idx_0].get_token_program(),
        );
        let (token_b, token_b_program) = (
            tradable_mints[idx_1].pubkey,
            tradable_mints[idx_1].get_token_program(),
        );

        let token_account_a = get_associated_token_address_with_program_id(
            &keypair.pubkey(),
            &token_a,
            &token_a_program,
        );
        let token_account_b = get_associated_token_address_with_program_id(
            &keypair.pubkey(),
            &token_b,
            &token_b_program,
        );

        // Token A account (source) — "infinite" balance
        let mut account_a = Account::new(LAMPORTS_PER_SOL, TokenAccount::LEN, &spl_token::ID);
        let mut account_a_data = TokenAccount::default();
        account_a_data.mint = token_a;
        account_a_data.owner = keypair.pubkey();
        account_a_data.state = AccountState::Initialized;
        account_a_data.amount = u64::MAX;
        account_a_data.pack_into_slice(account_a.data_as_mut_slice());

        // Token B account (destination)
        let mut account_b = Account::new(LAMPORTS_PER_SOL, TokenAccount::LEN, &spl_token::ID);
        let mut account_b_data = TokenAccount::default();
        account_b_data.mint = token_b;
        account_b_data.owner = keypair.pubkey();
        account_b_data.state = AccountState::Initialized;
        account_b_data.amount = 0;
        account_b_data.pack_into_slice(account_b.data_as_mut_slice());

        litesvm.set_account(token_account_a, account_a).unwrap();
        litesvm.set_account(token_account_b, account_b).unwrap();

        // Build swap instruction
        let ix = venue
            .generate_swap_instruction(request, keypair.pubkey())
            .unwrap();

        // Load all instruction accounts into SVM
        let pks: Vec<Pubkey> = ix.accounts.iter().map(|acc| acc.pubkey).collect();
        let accounts_to_load = cache.get_accounts(&pks).await.unwrap();
        for (account, key) in accounts_to_load.iter().zip(pks) {
            if let Some(acc) = account {
                if acc.executable {
                    continue;
                }
                litesvm.set_account(key, acc.clone()).unwrap();
            }
        }

        // Execute swap
        let blockhash = litesvm.latest_blockhash();
        let tx = Transaction::new_signed_with_payer(
            &[ix],
            Some(&keypair.pubkey()),
            &[keypair],
            blockhash,
        );

        let simulation_result = litesvm.simulate_transaction(tx).unwrap();

        // Read output amount
        let account_b = simulation_result
            .post_accounts
            .into_iter()
            .find(|(pk, _)| pk == &token_account_b)
            .map(|(_, acc)| acc)
            .unwrap();
        let post_b =
            TokenAccount::unpack_from_slice(account_b.data()).expect("Failed to unpack token B");
        post_b.amount
    }

    fn sample_log_uniform_u64(lo: u64, hi: u64) -> u64 {
        assert!(lo >= 1);
        assert!(lo <= hi);
        let lo_f = lo as f64;
        let hi_f = hi as f64;
        let r: f64 = rand::rng().random();
        let log_val = lo_f.ln() + r * (hi_f.ln() - lo_f.ln());
        (log_val.exp() as u64).clamp(lo, hi)
    }

    // ─── Test 1: Boundary simulation ────────────────────────────────────

    #[rstest]
    #[tokio::test]
    #[case("6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk")]
    async fn test_bound_simulation(#[case] pool_key: Pubkey) {
        init_test_logger();

        let rpc_url = env::var("SOLANA_RPC_URL").unwrap();
        let rpc = RpcClient::new(rpc_url);
        let pool_account = rpc.get_account(&pool_key).await.unwrap();

        let cache = RpcClientCache::new(rpc);
        let mut venue = MnmDlmmVenue::from_account(&pool_key, &pool_account).unwrap();
        venue.update_state(&cache).await.unwrap();

        let (mut litesvm, keypair) = setup_litesvm();

        // Sync clock
        let latest_clock = cache.get_account(&clock::ID).await.unwrap();
        let latest_clock: Clock = latest_clock
            .as_ref()
            .ok_or(TradingVenueError::NoAccountFound(clock::ID.into()))
            .unwrap()
            .deserialize_data()
            .unwrap();
        litesvm.set_sysvar::<Clock>(&latest_clock);

        let tradable_mints = venue.get_token_info();
        assert_eq!(tradable_mints.len(), 2);

        for (in_idx, out_idx) in [(0u8, 1u8), (1u8, 0u8)] {
            let bounds = venue.bounds(in_idx, out_idx);
            let (lower, upper) = match bounds {
                Ok(b) => b,
                Err(e) => {
                    log::warn!("Skipping direction ({}, {}): {:?}", in_idx, out_idx, e);
                    continue;
                }
            };

            for bound in [lower, upper] {
                let request = QuoteRequest {
                    input_mint: venue.get_token(in_idx as usize).unwrap().pubkey,
                    output_mint: venue.get_token(out_idx as usize).unwrap().pubkey,
                    amount: bound,
                    swap_type: SwapType::ExactIn,
                };

                let sim = sim_quote_request(
                    &venue, &cache, request.clone(), &mut litesvm, &keypair,
                ).await;
                let quote = venue.quote(request).unwrap();

                log::debug!(
                    "Boundary={} Simulated={} Quote={} Delta={}",
                    bound, sim, quote.expected_output,
                    quote.expected_output.abs_diff(sim)
                );

                assert_eq!(quote.expected_output.abs_diff(sim), 0);
            }
        }
    }

    // ─── Test 2: Random sampling ────────────────────────────────────────

    #[rstest]
    #[tokio::test]
    #[case("6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk")]
    async fn test_random_samples(#[case] pool_key: Pubkey) {
        init_test_logger();

        let rpc_url = env::var("SOLANA_RPC_URL").unwrap();
        let rpc = RpcClient::new(rpc_url);
        let pool_account = rpc.get_account(&pool_key).await.unwrap();

        let cache = RpcClientCache::new(rpc);
        let mut venue = MnmDlmmVenue::from_account(&pool_key, &pool_account).unwrap();
        venue.update_state(&cache).await.unwrap();

        let (mut litesvm, keypair) = setup_litesvm();

        let latest_clock = cache.get_account(&clock::ID).await.unwrap();
        let latest_clock: Clock = latest_clock
            .as_ref()
            .ok_or(TradingVenueError::NoAccountFound(clock::ID.into()))
            .unwrap()
            .deserialize_data()
            .unwrap();
        litesvm.set_sysvar::<Clock>(&latest_clock);

        for (in_idx, out_idx) in [(0u8, 1u8), (1u8, 0u8)] {
            let (lb, ub) = match venue.bounds(in_idx, out_idx) {
                Ok(b) => b,
                Err(_) => continue,
            };

            for _ in 0..50 {
                let amount = sample_log_uniform_u64(lb, ub);

                let request = QuoteRequest {
                    input_mint: venue.get_token(in_idx as usize).unwrap().pubkey,
                    output_mint: venue.get_token(out_idx as usize).unwrap().pubkey,
                    amount,
                    swap_type: SwapType::ExactIn,
                };

                let sim = sim_quote_request(
                    &venue, &cache, request.clone(), &mut litesvm, &keypair,
                ).await;
                let quote = venue.quote(request).unwrap();

                log::debug!(
                    "Random: sim={} quote={} delta={}",
                    sim, quote.expected_output,
                    quote.expected_output.abs_diff(sim)
                );

                assert_eq!(quote.expected_output.abs_diff(sim), 0);
            }
        }
    }

    // ─── Test 3: Monotonicity ───────────────────────────────────────────

    #[rstest]
    #[tokio::test]
    #[case("6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk")]
    async fn test_monotone(#[case] pool_key: String) {
        init_test_logger();

        let pool_key = Pubkey::from_str(&pool_key).unwrap();
        let rpc_url = env::var("SOLANA_RPC_URL").unwrap();
        let rpc = RpcClient::new(rpc_url);
        let pool_account = rpc.get_account(&pool_key).await.unwrap();

        let cache = RpcClientCache::new(rpc);
        let mut venue = MnmDlmmVenue::from_account(&pool_key, &pool_account).unwrap();
        venue.update_state(&cache).await.unwrap();

        let token_info = venue.get_token_info();
        assert_eq!(token_info.len(), 2);

        for (in_idx, out_idx) in [(0u8, 1u8), (1u8, 0u8)] {
            let (lb, ub) = match venue.bounds(in_idx, out_idx) {
                Ok(b) => b,
                Err(_) => continue,
            };

            let mut test_amounts: Vec<u64> = (0..50)
                .map(|_| sample_log_uniform_u64(lb, ub))
                .collect();
            test_amounts.sort();

            let mut prev = 0;
            for amount in test_amounts {
                let result = venue
                    .quote(QuoteRequest {
                        input_mint: token_info[in_idx as usize].pubkey,
                        output_mint: token_info[out_idx as usize].pubkey,
                        amount,
                        swap_type: SwapType::ExactIn,
                    })
                    .expect("Quote failed");

                assert!(
                    prev <= result.expected_output,
                    "Not monotone: prev={} > output={}",
                    prev,
                    result.expected_output
                );
                prev = result.expected_output;
            }
        }
    }

    // ─── Test 4: Quoting speed ──────────────────────────────────────────

    #[rstest]
    #[tokio::test]
    #[case("6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk", 10_000)]
    async fn test_quoting_speed(#[case] pool_key: String, #[case] iterations: usize) {
        init_test_logger();

        let pool_key = Pubkey::from_str(&pool_key).unwrap();
        let rpc_url = env::var("SOLANA_RPC_URL").unwrap();
        let rpc = RpcClient::new(rpc_url);
        let pool_account = rpc.get_account(&pool_key).await.unwrap();

        let cache = RpcClientCache::new(rpc);
        let mut venue = MnmDlmmVenue::from_account(&pool_key, &pool_account).unwrap();
        venue.update_state(&cache).await.unwrap();

        let token_info = venue.get_token_info();
        assert_eq!(token_info.len(), 2);

        for (in_idx, out_idx) in [(0u8, 1u8), (1u8, 0u8)] {
            let input_mint = token_info[in_idx as usize].pubkey;
            let output_mint = token_info[out_idx as usize].pubkey;

            let (lb, ub) = match venue.bounds(in_idx, out_idx) {
                Ok(b) => b,
                Err(_) => continue,
            };

            let test_amounts: Vec<u64> = (0..iterations)
                .map(|_| sample_log_uniform_u64(lb, ub))
                .collect();

            let start = Instant::now();
            for amount in test_amounts {
                let _result = venue
                    .quote(QuoteRequest {
                        input_mint,
                        output_mint,
                        amount,
                        swap_type: SwapType::ExactIn,
                    })
                    .expect("Quote failed");
            }
            let elapsed = start.elapsed().as_secs_f64();
            let avg_time = elapsed / iterations as f64;

            log::info!(
                "Average quoting speed ({} -> {}): {:.6}s",
                input_mint, output_mint, avg_time
            );

            assert!(
                avg_time < 0.0001,
                "Quoting too slow: {:.6}s avg (need < 0.0001s)",
                avg_time
            );
        }
    }
}
