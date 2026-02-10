'use client';

import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import { useWallet } from '@solana/wallet-adapter-react';
import type { Position } from '@sdk/types';
import { useMnm } from './useMnm';
import { useInterval } from './useInterval';
import { POSITION_POLL_MS } from '@/lib/constants';

export interface PositionEntry {
  address: PublicKey;
  account: Position;
}

/**
 * Fetch ALL positions owned by the connected wallet across all pools.
 */
export function useAllPositions() {
  const client = useMnm();
  const { publicKey } = useWallet();
  const [positions, setPositions] = useState<PositionEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!publicKey) {
      setPositions([]);
      setLoading(false);
      return;
    }
    try {
      const result = await client.fetchAllPositionsByOwner(publicKey);
      setPositions(result);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch positions');
    } finally {
      setLoading(false);
    }
  }, [client, publicKey?.toBase58()]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);

  useInterval(refresh, publicKey ? POSITION_POLL_MS : null);

  return { positions, loading, error, refresh };
}
