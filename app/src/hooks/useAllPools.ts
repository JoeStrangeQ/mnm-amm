'use client';

import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import type { PoolState } from '@sdk/types';
import { useMnm } from './useMnm';
import { useInterval } from './useInterval';
import { POOL_POLL_MS, SEED_POOL_ADDRESSES } from '@/lib/constants';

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
      // Try fetching all pools via getProgramAccounts
      const allPools = await client.fetchAllPools();

      if (allPools.length > 0) {
        setPools(allPools);
      } else if (SEED_POOL_ADDRESSES.length > 0) {
        // Fallback: fetch each seed pool address individually
        const entries = await fetchSeedPools(client);
        setPools(entries);
      } else {
        setPools([]);
      }
      setError(null);
    } catch (err: any) {
      // If getProgramAccounts fails (e.g. RPC limitation), fall back to seed pools
      if (SEED_POOL_ADDRESSES.length > 0) {
        try {
          const entries = await fetchSeedPools(client);
          if (entries.length > 0) {
            setPools(entries);
            setError(null);
            return;
          }
        } catch {
          // ignore fallback error
        }
      }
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
    .map((r) => r.value);
}
