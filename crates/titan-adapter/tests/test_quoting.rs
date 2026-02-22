#[cfg(test)]
mod simulations {
    //! Quoting and simulation tests for the MnM DLMM venue.
    //!
    //! Tests ensure:
    //! - Off-chain quote matches on-chain execution at boundaries
    //! - Random log-uniform samples match simulated execution
    //! - Quote function is monotone (more input → more output)
    //! - Quoting speed is under 0.1ms per quote
    //!
    //! These tests use LiteSVM to simulate real swaps against the MnM program.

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

    use mnm_titan_adapter::{MnmDlmmVenue, MNM_PROGRAM_ID};
    use titan_integration_template::trading_venue::SwapType;
    use titan_integration_template::{
        account_caching::AccountsCache,
        account_caching::rpc_cache::RpcClientCache,
        trading_venue::{
            FromAccount, QuoteRequest, TradingVenue,
            error::TradingVenueError,
        },
    };

    fn init_test_logger() {
        let _ = env_logger::builder().is_test(true).try_init();
    }

    /// Create a LiteSVM instance with the MnM program loaded.
    pub fn setup_litesvm() -> (LiteSVM, Keypair) {
        let mut litesvm = LiteSVM::new()
            .with_compute_budget(ComputeBudget {
                compute_unit_limit: 1_400_000,
                ..Default::default()
            })
            .with_blockhash_check(false)
            .with_sigverify(false)
            .with_transaction_history(0);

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

        // Create synthetic token accounts
        let mut account_a = Account::new(LAMPORTS_PER_SOL, TokenAccount::LEN, &spl_token::ID);
        let mut account_a_data = TokenAccount::default();
        account_a_data.mint = token_a;
        account_a_data.owner = keypair.pubkey();
        account_a_data.state = AccountState::Initialized;
        account_a_data.amount = u64::MAX;
        account_a_data.pack_into_slice(account_a.data_as_mut_slice());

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

        // Execute
        let blockhash = litesvm.latest_blockhash();
        let tx = Transaction::new_signed_with_payer(
            &[ix],
            Some(&keypair.pubkey()),
            &[keypair],
            blockhash,
        );

        let simulation_result = litesvm.simulate_transaction(tx).unwrap();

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
        let log_lo = (lo as f64).ln();
        let log_hi = (hi as f64).ln();
        let r: f64 = rand::rng().random();
        let log_val = log_lo + r * (log_hi - log_lo);
        (log_val.exp() as u64).clamp(lo, hi)
    }

    // ─── Test 1: Boundary simulation ────────────────────────────────────────

    #[rstest]
    #[tokio::test]
    #[case("J7bVBsCeBJmF4p7BQBqMNr6jU5RVNXPTdRyNtnD7h3Br")] // Replace with actual MnM mainnet pool address
    async fn test_bound_simulation(#[case] pool_key: Pubkey) {
        init_test_logger();

        let rpc_url = env::var("SOLANA_RPC_URL").unwrap();
        let rpc = RpcClient::new(rpc_url);
        let pool_account = rpc.get_account(&pool_key).await.unwrap();

        let cache = RpcClientCache::new(rpc);
        let mut venue = MnmDlmmVenue::from_account(&pool_key, &pool_account).unwrap();
        venue.update_state(&cache).await.unwrap();

        let (mut litesvm, keypair) = setup_litesvm();

        // Load MnM program binary
        // NOTE: Place the compiled MnM .so at programs/<PROGRAM_ID>.so
        litesvm
            .add_program_from_file(
                MNM_PROGRAM_ID,
                format!("programs/{}.so", MNM_PROGRAM_ID),
            )
            .unwrap();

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

        for (in_idx, out_idx) in [(0, 1), (1, 0)] {
            let (lower, upper) = venue.bounds(in_idx as u8, out_idx as u8).unwrap();

            for bound in [lower, upper] {
                let request = QuoteRequest {
                    input_mint: venue.get_token(in_idx).unwrap().pubkey,
                    output_mint: venue.get_token(out_idx).unwrap().pubkey,
                    amount: bound,
                    swap_type: SwapType::ExactIn,
                };

                let sim =
                    sim_quote_request(&venue, &cache, request.clone(), &mut litesvm, &keypair)
                        .await;
                let quote = venue.quote(request).unwrap();

                log::debug!(
                    "Boundary = {}\nSimulated = {}\nOff-chain quote = {}\nDelta = {}",
                    bound,
                    sim,
                    quote.expected_output,
                    quote.expected_output.abs_diff(sim)
                );

                assert_eq!(quote.expected_output.abs_diff(sim), 0);
            }
        }
    }

    // ─── Test 2: Random sampling simulation ─────────────────────────────────

    #[rstest]
    #[tokio::test]
    #[case("J7bVBsCeBJmF4p7BQBqMNr6jU5RVNXPTdRyNtnD7h3Br")]
    async fn test_random_samples(#[case] pool_key: Pubkey) {
        init_test_logger();

        let rpc_url = env::var("SOLANA_RPC_URL").unwrap();
        let rpc = RpcClient::new(rpc_url);
        let pool_account = rpc.get_account(&pool_key).await.unwrap();

        let cache = RpcClientCache::new(rpc);
        let mut venue = MnmDlmmVenue::from_account(&pool_key, &pool_account).unwrap();
        venue.update_state(&cache).await.unwrap();

        let (mut litesvm, keypair) = setup_litesvm();
        litesvm
            .add_program_from_file(MNM_PROGRAM_ID, format!("programs/{}.so", MNM_PROGRAM_ID))
            .unwrap();

        let latest_clock = cache.get_account(&clock::ID).await.unwrap();
        let latest_clock: Clock = latest_clock
            .as_ref()
            .ok_or(TradingVenueError::NoAccountFound(clock::ID.into()))
            .unwrap()
            .deserialize_data()
            .unwrap();
        litesvm.set_sysvar::<Clock>(&latest_clock);

        for (in_idx, out_idx) in [(0, 1), (1, 0)] {
            let (lb, ub) = venue.bounds(in_idx, out_idx).unwrap();

            for _ in 0..50 {
                let amount = sample_log_uniform_u64(lb, ub);

                let request = QuoteRequest {
                    input_mint: venue.get_token(in_idx as usize).unwrap().pubkey,
                    output_mint: venue.get_token(out_idx as usize).unwrap().pubkey,
                    amount,
                    swap_type: SwapType::ExactIn,
                };

                let sim =
                    sim_quote_request(&venue, &cache, request.clone(), &mut litesvm, &keypair)
                        .await;
                let quote = venue.quote(request).unwrap();

                log::debug!(
                    "Random sim: {}\nQuote: {}\nDelta: {}",
                    sim,
                    quote.expected_output,
                    quote.expected_output.abs_diff(sim)
                );

                assert_eq!(quote.expected_output.abs_diff(sim), 0);
            }
        }
    }

    // ─── Test 3: Monotonicity ───────────────────────────────────────────────

    #[rstest]
    #[tokio::test]
    #[case("J7bVBsCeBJmF4p7BQBqMNr6jU5RVNXPTdRyNtnD7h3Br")]
    async fn test_monotone(#[case] pool_key: String) {
        init_test_logger();

        let pool_key: Pubkey = Pubkey::from_str(&pool_key).unwrap();

        let rpc_url = env::var("SOLANA_RPC_URL").unwrap();
        let rpc = RpcClient::new(rpc_url);
        let pool_account = rpc.get_account(&pool_key).await.unwrap();

        let cache = RpcClientCache::new(rpc);
        let mut venue = MnmDlmmVenue::from_account(&pool_key, &pool_account).unwrap();
        venue.update_state(&cache).await.unwrap();

        let token_info = venue.get_token_info();
        assert_eq!(token_info.len(), 2);

        for (in_idx, out_idx) in [(0, 1), (1, 0)] {
            let (lb, ub) = venue.bounds(in_idx, out_idx).unwrap();
            let mut test_amounts: Vec<u64> = (0..50)
                .map(|_| sample_log_uniform_u64(lb, ub))
                .collect();
            test_amounts.sort();

            let mut prev = 0u64;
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
                    "Swap function is not monotone (prev: {}) > (output: {})",
                    prev,
                    result.expected_output
                );
                prev = result.expected_output;
            }
        }
    }

    // ─── Test 4: Quoting speed ──────────────────────────────────────────────

    #[rstest]
    #[tokio::test]
    #[case("J7bVBsCeBJmF4p7BQBqMNr6jU5RVNXPTdRyNtnD7h3Br", 10_000)]
    async fn test_quoting_speed(#[case] pool_key: String, #[case] iterations: usize) {
        init_test_logger();

        let pool_key: Pubkey = Pubkey::from_str(&pool_key).unwrap();

        let rpc_url = env::var("SOLANA_RPC_URL").unwrap();
        let rpc = RpcClient::new(rpc_url);
        let pool_account = rpc.get_account(&pool_key).await.unwrap();

        let cache = RpcClientCache::new(rpc);
        let mut venue = MnmDlmmVenue::from_account(&pool_key, &pool_account).unwrap();
        venue.update_state(&cache).await.unwrap();

        let token_info = venue.get_token_info();
        assert_eq!(token_info.len(), 2);

        for (in_idx, out_idx) in [(0, 1), (1, 0)] {
            let input_mint = token_info[in_idx as usize].pubkey;
            let output_mint = token_info[out_idx as usize].pubkey;

            let (lb, ub) = venue.bounds(in_idx, out_idx).unwrap();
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
                "Average quoting speed for ({} -> {}): {:.6}s",
                input_mint,
                output_mint,
                avg_time
            );

            assert!(
                avg_time < 0.0001,
                "Failed quoting speed test: {:.6}s avg (limit: 0.0001s)",
                avg_time
            );
        }
    }
}
