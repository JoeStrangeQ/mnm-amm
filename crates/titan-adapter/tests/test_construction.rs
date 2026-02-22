#[cfg(test)]
mod test_construction {
    //! Integration test ensuring that the MnM DLMM venue:
    //! - Can be constructed from on-chain account data
    //! - Can load required state via the AccountsCache
    //! - Returns valid token info
    //! - Supports quoting for both swap directions
    //! - Exposes sane quoting boundaries
    //!
    //! Follows the Titan integration template test pattern.

    use std::env;

    use rstest::rstest;
    use solana_client::nonblocking::rpc_client::RpcClient;
    use solana_pubkey::Pubkey;

    use titan_integration_template::account_caching::rpc_cache::RpcClientCache;
    use titan_integration_template::trading_venue::{
        FromAccount, QuoteRequest, SwapType, TradingVenue,
    };

    use assert_no_alloc::*;

    use mnm_titan_adapter::MnmDlmmVenue;

    #[cfg(debug_assertions)]
    #[global_allocator]
    static A: AllocDisabler = AllocDisabler;

    fn init_test_logger() {
        let _ = env_logger::builder().is_test(true).try_init();
    }

    /// Test that the MnM DLMM venue can be constructed, loaded, and quoted.
    ///
    /// Requires SOLANA_RPC_URL env var and a live MnM pool on mainnet.
    /// Pass the pool address as the test case parameter.
    #[rstest]
    #[tokio::test]
    #[case("J7bVBsCeBJmF4p7BQBqMNr6jU5RVNXPTdRyNtnD7h3Br")] // Replace with actual MnM mainnet pool address
    async fn test_construction(#[case] pool_key: String) {
        init_test_logger();

        let pool_key: Pubkey = pool_key.parse().expect("Invalid pool pubkey");

        let rpc_url = env::var("SOLANA_RPC_URL")
            .expect("SOLANA_RPC_URL must be set for integration tests");
        let rpc = RpcClient::new(rpc_url);

        // Fetch pool account and construct venue
        let pool_account = rpc
            .get_account(&pool_key)
            .await
            .expect("Failed to fetch pool account");

        let mut venue = MnmDlmmVenue::from_account(&pool_key, &pool_account)
            .expect("Failed to construct venue from account");

        // Load state via cache
        let cache = RpcClientCache::new(rpc);
        venue
            .update_state(&cache)
            .await
            .expect("Venue state update failed");

        assert!(venue.initialized(), "Venue should be initialized after update");

        // Validate token metadata
        let token_info = venue.get_token_info();
        log::info!("Loaded token info: {:#?}", token_info);
        assert_eq!(token_info.len(), 2, "MnM DLMM pools always have 2 tokens");

        // Test zero-input quoting (required by Titan)
        let zero_quote = venue.quote(QuoteRequest {
            input_mint: token_info[0].pubkey,
            output_mint: token_info[1].pubkey,
            amount: 0,
            swap_type: SwapType::ExactIn,
        }).expect("Zero-input quote should not fail");
        assert_eq!(zero_quote.expected_output, 0);

        // For each direction, validate boundaries and quotes
        for (input_idx, output_idx) in [(0u8, 1u8), (1u8, 0u8)] {
            log::info!("Checking bounds for pair ({}, {})", input_idx, output_idx);

            let (lower_bound, upper_bound) =
                assert_no_alloc(|| venue.bounds(input_idx, output_idx))
                    .expect("Boundary search failed");

            assert!(
                lower_bound < upper_bound,
                "Lower bound must be strictly less than upper bound"
            );

            let input_mint = token_info[input_idx as usize].pubkey;
            let output_mint = token_info[output_idx as usize].pubkey;

            // Quote at lower bound
            let lb_result = assert_no_alloc(|| {
                venue.quote(QuoteRequest {
                    input_mint,
                    output_mint,
                    amount: lower_bound,
                    swap_type: SwapType::ExactIn,
                })
            })
            .expect("Lower-bound quote failed");

            log::info!("Lower-bound quote: {:#?}", lb_result);
            assert!(!lb_result.not_enough_liquidity);
            assert!(lb_result.expected_output > 0);

            // Quote at upper bound
            let ub_result = assert_no_alloc(|| {
                venue.quote(QuoteRequest {
                    input_mint,
                    output_mint,
                    amount: upper_bound,
                    swap_type: SwapType::ExactIn,
                })
            })
            .expect("Upper-bound quote failed");

            log::info!("Upper-bound quote: {:#?}", ub_result);
            assert!(!ub_result.not_enough_liquidity);
            assert!(ub_result.expected_output > 0);
        }
    }
}
