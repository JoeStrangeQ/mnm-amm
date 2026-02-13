'use client';

import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import type { Position } from '@sdk/types';
import { useMnm } from './useMnm';
import { useInterval } from './useInterval';
import { POSITION_POLL_MS } from '@/lib/constants';

interface PositionEntry {
  address: PublicKey;
  account: Position;
}

/**
 * Fetch ALL positions in a pool regardless of owner.
 * Used to display seeded / other users' positions.
 */
export function usePoolPositions(pool: PublicKey | null) {
  const client = useMnm();
  const [positions, setPositions] = useState<PositionEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!pool) {
      setPositions([]);
      setLoading(false);
      return;
    }
    try {
      const result = await client.fetchPositionsByPool(pool);
      setPositions(result);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch pool positions');
    } finally {
      setLoading(false);
    }
  }, [client, pool?.toBase58()]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);

  useInterval(refresh, pool ? POSITION_POLL_MS : null);

  return { positions, loading, error, refresh };
}
