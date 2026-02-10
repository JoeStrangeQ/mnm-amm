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
      : priceImpact < 0.5
        ? 'text-m-accent-hot'
        : priceImpact < 2
          ? 'text-m-accent-warn'
          : 'text-m-accent-danger';

  return (
    <div className="mt-4 border-t border-white/[0.06] pt-3 space-y-0 text-sm">
      {amountOut && (
        <div className="flex items-center justify-between py-2">
          <span className="flex items-center gap-2 text-m-text-secondary">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="shrink-0">
              <path d="M2 7h10M8 3l4 4-4 4"/>
            </svg>
            Expected Output
          </span>
          <span className="text-m-text-primary font-mono font-medium tabular-nums">
            {formatBN(amountOut)}{symbolOut ? ` ${symbolOut}` : ''}
          </span>
        </div>
      )}
      {fee && (
        <div className="flex items-center justify-between py-2 border-t border-white/[0.06]/50">
          <span className="flex items-center gap-2 text-m-text-secondary">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" className="shrink-0">
              <path d="M7 1v12M4 4l6 6M10 4L4 10"/>
            </svg>
            Fee
          </span>
          <span className="text-m-text-secondary font-mono tabular-nums">{formatBN(fee)}</span>
        </div>
      )}
      {priceImpact !== null && (
        <div className="flex items-center justify-between py-2 border-t border-white/[0.06]/50">
          <span className="flex items-center gap-2 text-m-text-secondary">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="shrink-0">
              <path d="M2 12l4-4 2 2 4-6"/>
            </svg>
            Price Impact
          </span>
          <span className={`font-mono font-semibold tabular-nums ${impactColor}`}>
            {priceImpact.toFixed(2)}%
          </span>
        </div>
      )}
    </div>
  );
}
