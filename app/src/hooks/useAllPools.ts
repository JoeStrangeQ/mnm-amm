'use client';

import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import type { PoolState } from '@sdk/types';
import { useMnm } from './useMnm';
import { useInterval } from './useInterval';
import { POOL_POLL_MS, SEED_POOL_ADDRESSES, HIDDEN_POOLS } from '@/lib/constants';

export interface PoolEntry {
  address: PublicKey;
  account: PoolState;
}

/**
 * Fetch all MnM pools. Falls back to SEED_POOL_ADDRESSES if
 * getProgramAccounts returns empty (e.g. RPC doesn't support it).
 */
export function useAllPools() {
  const client = useMnm();
  const [pools, setPools] = useState<PoolEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      // When seed pools are configured, show only those (avoids stale/old pools)
      if (SEED_POOL_ADDRESSES.length > 0) {
        const entries = await fetchSeedPools(client);
        setPools(entries);
        setError(null);
        return;
      }

      // No seeds configured — discover all pools via getProgramAccounts
      const allPools = await client.fetchAllPools();
      setPools(allPools.filter((p) => !HIDDEN_POOLS.has(p.address.toBase58())));
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch pools');
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);

  useInterval(refresh, POOL_POLL_MS);

  return { pools, loading, error, refresh };
}

/**
 * Fetch pools from SEED_POOL_ADDRESSES, skipping any that fail.
 */
async function fetchSeedPools(client: { fetchPool: (key: PublicKey) => Promise<PoolState> }): Promise<PoolEntry[]> {
  const results = await Promise.allSettled(
    SEED_POOL_ADDRESSES.map(async (addr) => {
      const key = new PublicKey(addr);
      const account = await client.fetchPool(key);
      return { address: key, account };
    })
  );
  return results
    .filter((r): r is PromiseFulfilledResult<PoolEntry> => r.status === 'fulfilled')
    .map((r) => r.value)
    .filter((p) => !HIDDEN_POOLS.has(p.address.toBase58()));
}
