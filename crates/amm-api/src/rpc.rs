//! RPC client for fetching on-chain MnM pool state.

use mnm_amm_core::state::{self, BinArray, PoolState, BINS_PER_ARRAY};
use mnm_amm_cpi::{find_bin_array, find_pool, find_tick_map, find_vault_x, find_vault_y};
use solana_client::nonblocking::rpc_client::RpcClient;
use solana_sdk::pubkey::Pubkey;
use std::str::FromStr;
use std::sync::Arc;

pub struct PoolInfo {
    pub address: Pubkey,
    pub state: PoolState,
    pub bin_array: BinArray,
    pub bin_array_address: Pubkey,
    pub tick_map_address: Pubkey,
    pub vault_x: Pubkey,
    pub vault_y: Pubkey,
}

pub async fn fetch_pool(rpc: &RpcClient, pool_address: &Pubkey) -> anyhow::Result<PoolInfo> {
    let data = rpc.get_account_data(pool_address).await?;
    let pool: PoolState = state::deserialize(&data)
        .ok_or_else(|| anyhow::anyhow!("Failed to deserialize pool"))?;

    let arr_idx = pool.active_bin_id.div_euclid(BINS_PER_ARRAY as i32);
    let program_id = Pubkey::from(state::PROGRAM_ID);

    // Derive PDAs using CPI crate
    let (tick_map_address, _) = find_tick_map(pool_address);
    let (bin_array_address, _) = find_bin_array(pool_address, arr_idx);
    let (vault_x, _) = find_vault_x(pool_address);
    let (vault_y, _) = find_vault_y(pool_address);

    let ba_data = rpc.get_account_data(&bin_array_address).await?;
    let bin_array: BinArray = state::deserialize(&ba_data)
        .ok_or_else(|| anyhow::anyhow!("Failed to deserialize bin array"))?;

    Ok(PoolInfo {
        address: *pool_address,
        state: pool,
        bin_array,
        bin_array_address,
        tick_map_address,
        vault_x,
        vault_y,
    })
}

/// Fetch all MnM pools via getProgramAccounts.
pub async fn fetch_all_pools(rpc: &RpcClient) -> anyhow::Result<Vec<(Pubkey, PoolState)>> {
    use solana_client::rpc_filter::{Memcmp, RpcFilterType};
    use solana_client::rpc_config::RpcProgramAccountsConfig;
    use solana_sdk::account::Account;

    let program_id = Pubkey::from(state::PROGRAM_ID);

    // Filter by account size (8 disc + 376 pool = 384)
    let config = RpcProgramAccountsConfig {
        filters: Some(vec![
            RpcFilterType::DataSize(384),
        ]),
        ..Default::default()
    };

    let accounts = rpc.get_program_accounts_with_config(&program_id, config).await?;

    let mut pools = Vec::new();
    for (pubkey, account) in accounts {
        if let Some(pool) = state::deserialize::<PoolState>(&account.data) {
            pools.push((pubkey, pool));
        }
    }

    Ok(pools)
}
