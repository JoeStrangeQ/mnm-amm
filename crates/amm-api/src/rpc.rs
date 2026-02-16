//! RPC client for fetching on-chain MnM pool state.

use mnm_amm_core::state::{self, BinArray, PoolState, BINS_PER_ARRAY};
use mnm_amm_cpi::{find_bin_array, find_tick_map, find_vault_x, find_vault_y};
use solana_client::nonblocking::rpc_client::RpcClient;
use solana_sdk::pubkey::Pubkey;

pub struct PoolInfo {
    pub address: Pubkey,
    pub state: PoolState,
    /// The bin array containing the active bin.
    pub bin_array: BinArray,
    pub bin_array_address: Pubkey,
    /// Adjacent bin arrays (left and/or right of active). May be empty.
    pub adjacent_arrays: Vec<(Pubkey, BinArray)>,
    pub tick_map_address: Pubkey,
    pub vault_x: Pubkey,
    pub vault_y: Pubkey,
}

impl PoolInfo {
    /// Collect references to all bin arrays (active + adjacent) for multi-array quoting.
    pub fn all_bin_arrays(&self) -> Vec<&BinArray> {
        let mut arrays: Vec<&BinArray> = vec![&self.bin_array];
        for (_, ba) in &self.adjacent_arrays {
            arrays.push(ba);
        }
        arrays
    }
}

pub async fn fetch_pool(rpc: &RpcClient, pool_address: &Pubkey) -> anyhow::Result<PoolInfo> {
    let data = rpc.get_account_data(pool_address).await?;
    let pool: PoolState = state::deserialize(&data)
        .ok_or_else(|| anyhow::anyhow!("Failed to deserialize pool"))?;

    let arr_idx = pool.active_bin_id.div_euclid(BINS_PER_ARRAY as i32);
    // Derive PDAs using CPI crate
    let (tick_map_address, _) = find_tick_map(pool_address);
    let (bin_array_address, _) = find_bin_array(pool_address, arr_idx);
    let (vault_x, _) = find_vault_x(pool_address);
    let (vault_y, _) = find_vault_y(pool_address);

    // Fetch active bin array + adjacent arrays in parallel for cross-array quoting
    let (left_addr, _) = find_bin_array(pool_address, arr_idx - 1);
    let (right_addr, _) = find_bin_array(pool_address, arr_idx + 1);

    let accounts = rpc.get_multiple_accounts(&[bin_array_address, left_addr, right_addr]).await?;

    let bin_array: BinArray = accounts[0].as_ref()
        .and_then(|a| state::deserialize(&a.data))
        .ok_or_else(|| anyhow::anyhow!("Failed to deserialize active bin array"))?;

    let mut adjacent_arrays = Vec::new();
    if let Some(Some(left_account)) = accounts.get(1) {
        if let Some(ba) = state::deserialize::<BinArray>(&left_account.data) {
            adjacent_arrays.push((left_addr, ba));
        }
    }
    if let Some(Some(right_account)) = accounts.get(2) {
        if let Some(ba) = state::deserialize::<BinArray>(&right_account.data) {
            adjacent_arrays.push((right_addr, ba));
        }
    }

    Ok(PoolInfo {
        address: *pool_address,
        state: pool,
        bin_array,
        bin_array_address,
        adjacent_arrays,
        tick_map_address,
        vault_x,
        vault_y,
    })
}

/// Fetch all MnM pools via getProgramAccounts.
pub async fn fetch_all_pools(rpc: &RpcClient) -> anyhow::Result<Vec<(Pubkey, PoolState)>> {
    use solana_client::rpc_filter::RpcFilterType;
    use solana_client::rpc_config::RpcProgramAccountsConfig;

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
