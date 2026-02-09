'use client';

import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import { useWallet } from '@solana/wallet-adapter-react';
import type { Position } from '@sdk/types';
import { useVelocity } from './useVelocity';
import { useInterval } from './useInterval';
import { POSITION_POLL_MS } from '@/lib/constants';

interface PositionEntry {
  address: PublicKey;
  account: Position;
}

export function usePositions(pool: PublicKey | null) {
  const client = useVelocity();
  const { publicKey } = useWallet();
  const [positions, setPositions] = useState<PositionEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!pool || !publicKey) {
      setPositions([]);
      setLoading(false);
      return;
    }
    try {
      const result = await client.fetchPositionsByOwner(pool, publicKey);
      setPositions(result);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch positions');
    } finally {
      setLoading(false);
    }
  }, [client, pool?.toBase58(), publicKey?.toBase58()]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);

  useInterval(refresh, pool && publicKey ? POSITION_POLL_MS : null);

  return { positions, loading, error, refresh };
}
