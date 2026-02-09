'use client';

import BN from 'bn.js';
import { formatBN } from '@/lib/format';

interface SwapPreviewProps {
  amountOut: BN | null;
  fee: BN | null;
  priceImpact: number | null;
  symbolOut?: string;
}

export function SwapPreview({ amountOut, fee, priceImpact, symbolOut }: SwapPreviewProps) {
  if (!amountOut && !fee && priceImpact === null) return null;

  const impactColor =
    priceImpact === null
      ? 'text-m-text-tertiary'
      : priceImpact < 1
        ? 'text-m-accent-hot'
        : priceImpact < 3
          ? 'text-m-accent-warn'
          : 'text-m-accent-danger';

  return (
    <div className="mt-4 border-t border-m-border pt-3 space-y-2 text-sm px-1">
      {amountOut && (
        <div className="flex justify-between">
          <span className="text-m-text-secondary">Expected Output</span>
          <span className="text-m-text-primary font-mono font-medium tabular-nums">
            {formatBN(amountOut)}{symbolOut ? ` ${symbolOut}` : ''}
          </span>
        </div>
      )}
      {fee && (
        <div className="flex justify-between">
          <span className="text-m-text-secondary">Fee</span>
          <span className="text-m-text-secondary font-mono tabular-nums">{formatBN(fee)}</span>
        </div>
      )}
      {priceImpact !== null && (
        <div className="flex justify-between">
          <span className="text-m-text-secondary">Price Impact</span>
          <span className={`font-mono tabular-nums ${impactColor}`}>
            {priceImpact.toFixed(2)}%
          </span>
        </div>
      )}
    </div>
  );
}
