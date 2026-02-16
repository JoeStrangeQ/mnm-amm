'use client';

import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import type { PoolState } from '@sdk/types';
import { useMnm } from './useMnm';
import { useInterval } from './useInterval';
import { POOL_POLL_MS } from '@/lib/constants';

export function usePool(address: string) {
  const client = useMnm();
  const [pool, setPool] = useState<PoolState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!address || address === 'skip') {
      setLoading(false);
      return;
    }
    try {
      const poolKey = new PublicKey(address);
      const data = await client.fetchPool(poolKey);
      setPool(data);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch pool');
    } finally {
      setLoading(false);
    }
  }, [client, address]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);

  useInterval(refresh, POOL_POLL_MS);

  return { pool, loading, error, refresh };
}
