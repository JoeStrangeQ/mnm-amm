'use client';

import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import type { BinArray } from '@sdk/types';
import { useVelocity } from './useVelocity';
import { useInterval } from './useInterval';
import { POOL_POLL_MS } from '@/lib/constants';

export function useBinArray(pool: PublicKey | null, binArrayIndex: number | null) {
  const client = useVelocity();
  const [binArray, setBinArray] = useState<BinArray | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!pool || binArrayIndex === null) {
      setLoading(false);
      return;
    }
    try {
      const data = await client.fetchBinArrayByIndex(pool, binArrayIndex);
      setBinArray(data);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch bin array');
    } finally {
      setLoading(false);
    }
  }, [client, pool?.toBase58(), binArrayIndex]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);

  useInterval(refresh, pool && binArrayIndex !== null ? POOL_POLL_MS : null);

  return { binArray, loading, error, refresh };
}
