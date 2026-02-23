'use client';

import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import type { BinArray } from '@sdk/types';
import { useMnm } from './useMnm';
import { useInterval } from './useInterval';
import { POOL_POLL_MS } from '@/lib/constants';

/**
 * Fetch ALL BinArrays for a pool and merge bins into a single virtual BinArray.
 * This ensures the pool chart shows liquidity across all bin arrays.
 */
export function useBinArrays(pool: PublicKey | null) {
  const client = useMnm();
  const [binArrays, setBinArrays] = useState<Array<{ index: number; binArray: BinArray }>>([]);
  const [mergedBinArray, setMergedBinArray] = useState<BinArray | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!pool) { setLoading(false); return; }
    try {
      const arrays = await client.fetchAllBinArrays(pool);
      setBinArrays(arrays);

      // Merge all bin arrays into one for the chart
      if (arrays.length > 0) {
        // Use the first as template, merge all bins
        const merged: BinArray = {
          ...arrays[0].binArray,
          // Override bins with all arrays' bins combined
          bins: [],
        };

        // Build a map of all bins across all arrays
        const allBins: BinArray['bins'] = [];
        for (const { index, binArray } of arrays.sort((a, b) => a.index - b.index)) {
          for (let i = 0; i < binArray.bins.length; i++) {
            const globalBinId = index * 64 + i;
            allBins.push({
              ...binArray.bins[i],
              // Store the global bin ID for chart use
            });
          }
        }
        merged.bins = allBins;
        // Set the index to the lowest array index for correct bin ID calculation
        merged.index = arrays.sort((a, b) => a.index - b.index)[0].index;
        setMergedBinArray(merged);
      } else {
        setMergedBinArray(null);
      }
    } catch {
      // No bin arrays exist yet — normal for new pools
      setMergedBinArray(null);
    } finally {
      setLoading(false);
    }
  }, [client, pool?.toBase58()]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);

  useInterval(refresh, pool ? POOL_POLL_MS : null);

  return { binArrays, mergedBinArray, loading, refresh };
}
