'use client';

import { useState, useEffect } from 'react';
import BN from 'bn.js';
import { computeSwapAmount, computeFee, getPriceFromBinId, priceToDecimal } from '@sdk/math';
import type { BinArray, PoolState } from '@sdk/types';

interface SwapPreviewResult {
  amountOut: BN | null;
  fee: BN | null;
  priceImpact: number | null;
  loading: boolean;
}

/**
 * Simulate a swap across multiple bins within the loaded BinArray.
 * Walks bins in order (descending for X→Y, ascending for Y→X) until
 * the full input amount is consumed or bins are exhausted.
 */
function simulateMultiBinSwap(
  amountIn: BN,
  swapXtoY: boolean,
  pool: PoolState,
  binArray: BinArray,
): { amountOut: BN; binsUsed: number } {
  let remaining = amountIn.clone();
  let totalOut = new BN(0);
  let binsUsed = 0;

  // Start from the active bin, walk in the swap direction
  const activeBinId = pool.activeBinId;
  const arrayStart = binArray.index * 64;
  // For X→Y: price decreases, walk bins downward (active, active-1, ...)
  // For Y→X: price increases, walk bins upward (active, active+1, ...)
  const step = swapXtoY ? -1 : 1;

  for (
    let binId = activeBinId;
    binId >= arrayStart && binId < arrayStart + 64 && !remaining.isZero();
    binId += step
  ) {
    const innerIndex = binId - arrayStart;
    if (innerIndex < 0 || innerIndex >= 64) break;

    const bin = binArray.bins[innerIndex];
    if (!bin) break;

    const price = getPriceFromBinId(binId, pool.binStep);
    const swap = computeSwapAmount(
      remaining,
      bin.liquidityX,
      bin.liquidityY,
      price,
      swapXtoY,
    );

    if (swap.amountOut.isZero()) break;

    totalOut = totalOut.add(swap.amountOut);
    remaining = remaining.sub(swap.amountConsumed);
    binsUsed++;
  }

  return { amountOut: totalOut, binsUsed };
}

export function useSwapPreview(
  amountIn: BN | null,
  swapXtoY: boolean,
  binArray: BinArray | null,
  pool: PoolState | null,
): SwapPreviewResult {
  const [result, setResult] = useState<SwapPreviewResult>({
    amountOut: null,
    fee: null,
    priceImpact: null,
    loading: false,
  });

  useEffect(() => {
    if (!amountIn || amountIn.isZero() || !binArray || !pool) {
      setResult({ amountOut: null, fee: null, priceImpact: null, loading: false });
      return;
    }

    setResult((r) => ({ ...r, loading: true }));

    const timeout = setTimeout(() => {
      try {
        const innerIndex = pool.activeBinId - binArray.index * 64;
        if (innerIndex < 0 || innerIndex >= 64) {
          setResult({ amountOut: null, fee: null, priceImpact: null, loading: false });
          return;
        }

        const fee = computeFee(amountIn, pool.lpFeeBps + pool.protocolFeeBps);
        const amountAfterFee = amountIn.sub(fee);

        // Multi-bin simulation
        const { amountOut } = simulateMultiBinSwap(
          amountAfterFee,
          swapXtoY,
          pool,
          binArray,
        );

        // Price impact: compare effective rate vs spot rate
        // Both in the same units: Y-per-X in raw token terms (matching bin price)
        const spotRate = priceToDecimal(getPriceFromBinId(pool.activeBinId, pool.binStep));

        let priceImpact = 0;
        if (!amountOut.isZero() && !amountAfterFee.isZero() && spotRate > 0) {
          const inRaw = Number(amountAfterFee.toString());
          const outRaw = Number(amountOut.toString());

          // effectiveRate = Y per X (same as spotRate direction)
          const effectiveRate = swapXtoY
            ? outRaw / inRaw    // Y received per X spent
            : inRaw / outRaw;   // Y spent per X received

          // Impact = how much worse the effective rate is vs spot
          priceImpact = Math.abs(1 - effectiveRate / spotRate) * 100;
        }

        setResult({
          amountOut,
          fee,
          priceImpact,
          loading: false,
        });
      } catch {
        setResult({ amountOut: null, fee: null, priceImpact: null, loading: false });
      }
    }, 300);

    return () => clearTimeout(timeout);
  }, [amountIn?.toString(), swapXtoY, binArray, pool]);

  return result;
}
