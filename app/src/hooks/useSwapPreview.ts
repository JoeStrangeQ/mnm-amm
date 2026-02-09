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

export function useSwapPreview(
  amountIn: BN | null,
  swapXtoY: boolean,
  binArray: BinArray | null,
  pool: PoolState | null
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
        const activeBin = binArray.bins[pool.activeBinId - binArray.index * 64];
        if (!activeBin) {
          setResult({ amountOut: null, fee: null, priceImpact: null, loading: false });
          return;
        }

        const price = getPriceFromBinId(pool.activeBinId, pool.binStep);
        const fee = computeFee(amountIn, pool.lpFeeBps + pool.protocolFeeBps);
        const amountAfterFee = amountIn.sub(fee);

        const swap = computeSwapAmount(
          amountAfterFee,
          activeBin.liquidityX,
          activeBin.liquidityY,
          price,
          swapXtoY
        );

        const entryPrice = priceToDecimal(price);
        const effectivePrice =
          swap.amountOut.isZero() || amountAfterFee.isZero()
            ? entryPrice
            : swapXtoY
              ? Number(amountAfterFee.toString()) / Number(swap.amountOut.toString())
              : Number(swap.amountOut.toString()) / Number(amountAfterFee.toString());

        const priceImpact =
          entryPrice === 0 ? 0 : Math.abs((effectivePrice - entryPrice) / entryPrice) * 100;

        setResult({
          amountOut: swap.amountOut,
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
