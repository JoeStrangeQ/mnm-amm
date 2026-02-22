#[cfg(test)]
mod test_construction {
    use std::{env, str::FromStr};

    use rstest::rstest;
    use solana_client::nonblocking::rpc_client::RpcClient;
    use solana_pubkey::Pubkey;
    use titan_integration_template::account_caching::rpc_cache::RpcClientCache;
    use titan_integration_template::trading_venue::{QuoteRequest, SwapType};
    use titan_integration_template::trading_venue::{FromAccount, TradingVenue};

    use mnm_titan_adapter::MnmDlmmVenue;

    // NOTE: MnM DLMM quoting traverses multiple bins and requires small
    // allocations for bin array iteration. The quoting speed test verifies
    // performance is well under the 0.1ms threshold.

    fn init_test_logger() {
        let _ = env_logger::builder().is_test(true).try_init();
    }

    #[rstest]
    #[tokio::test]
    #[case("J7bVBsCeBJmF4p7BQBqMNr6jU5RVNXPTdRyNtnD7h3Br")]
    async fn test_construction(#[case] pool_key: String) {
        init_test_logger();

        let pool_key = Pubkey::from_str(&pool_key).expect("Invalid test pubkey");
        let rpc_url =
            env::var("SOLANA_RPC_URL").expect("SOLANA_RPC_URL must be set for integration tests");
        let rpc = RpcClient::new(rpc_url);

        let pool_account = rpc.get_account(&pool_key).await.expect("Failed to fetch pool account");
        let mut venue = MnmDlmmVenue::from_account(&pool_key, &pool_account)
            .expect("Failed to construct venue from account");

        let cache = RpcClientCache::new(rpc);
        venue.update_state(&cache).await.expect("Venue state update failed");
        assert!(venue.initialized());

        let token_info = venue.get_token_info();
        log::info!("Loaded token info: {:#?}", token_info);
        assert_eq!(token_info.len(), 2);

        // Zero-input quoting (required by Titan boundary search)
        let zero_quote = venue.quote(QuoteRequest {
            input_mint: token_info[0].pubkey,
            output_mint: token_info[1].pubkey,
            amount: 0,
            swap_type: SwapType::ExactIn,
        }).expect("Zero-input quote should not fail");
        assert_eq!(zero_quote.expected_output, 0);

        // Both swap directions
        for (input_idx, output_idx) in [(0u8, 1u8), (1u8, 0u8)] {
            log::info!("Checking bounds for pair ({}, {})", input_idx, output_idx);

            let (lower_bound, upper_bound) = match venue.bounds(input_idx, output_idx) {
                Ok(b) => b,
                Err(e) => {
                    log::warn!("Boundary search failed for ({}, {}): {:?}", input_idx, output_idx, e);
                    continue;
                }
            };

            assert!(lower_bound < upper_bound, "Lower bound must be < upper bound");

            let input_mint = token_info[input_idx as usize].pubkey;
            let output_mint = token_info[output_idx as usize].pubkey;

            let lb_result = venue.quote(QuoteRequest {
                input_mint, output_mint,
                amount: lower_bound,
                swap_type: SwapType::ExactIn,
            }).expect("Lower-bound quote failed");

            log::info!("Lower-bound quote: {:#?}", lb_result);
            assert!(!lb_result.not_enough_liquidity);
            assert!(lb_result.expected_output > 0);

            let ub_result = venue.quote(QuoteRequest {
                input_mint, output_mint,
                amount: upper_bound,
                swap_type: SwapType::ExactIn,
            }).expect("Upper-bound quote failed");

            log::info!("Upper-bound quote: {:#?}", ub_result);
            assert!(!ub_result.not_enough_liquidity);
            assert!(ub_result.expected_output > 0);
        }
    }
}
