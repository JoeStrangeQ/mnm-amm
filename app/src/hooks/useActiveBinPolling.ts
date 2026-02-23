'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useConnection } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';

const POLL_INTERVAL_MS = 3000;
const ACTIVE_BIN_OFFSET = 168; // 8 discriminator + 160 bytes

interface ActiveBinPollingResult {
  activeBinId: number | null;
  isLive: boolean;
  lastUpdate: number;
}

export function useActiveBinPolling(
  poolAddress: PublicKey | null
): ActiveBinPollingResult {
  const { connection } = useConnection();
  const [activeBinId, setActiveBinId] = useState<number | null>(null);
  const [isLive, setIsLive] = useState(false);
  const [lastUpdate, setLastUpdate] = useState(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);

  const poll = useCallback(async () => {
    if (!poolAddress || !mountedRef.current) return;
    try {
      const info = await connection.getAccountInfo(poolAddress);
      if (!info?.data || !mountedRef.current) return;
      // Read i32 little-endian at offset 168
      const view = new DataView(
        info.data.buffer,
        info.data.byteOffset + ACTIVE_BIN_OFFSET,
        4
      );
      const binId = view.getInt32(0, true);
      setActiveBinId(binId);
      setIsLive(true);
      setLastUpdate(Date.now());
    } catch {
      // Network errors are non-fatal; keep polling
      if (mountedRef.current) {
        setIsLive(false);
      }
    }
  }, [connection, poolAddress]);

  useEffect(() => {
    mountedRef.current = true;

    if (!poolAddress) {
      setActiveBinId(null);
      setIsLive(false);
      return;
    }

    // Initial fetch
    poll();

    intervalRef.current = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      mountedRef.current = false;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [poll, poolAddress]);

  return { activeBinId, isLive, lastUpdate };
}
