'use client';

import type { ChartBin } from '@/types';
import { formatPriceNumber } from '@/lib/format';

interface BinTooltipProps {
  bin: ChartBin | null;
  x: number;
  y: number;
  tokenXSymbol?: string;
  tokenYSymbol?: string;
}

function formatAmount(value: number): string {
  if (value === 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)}K`;
  if (value >= 1) return value.toFixed(4);
  return value.toFixed(6);
}

export function BinTooltip({ bin, x, y, tokenXSymbol = 'X', tokenYSymbol = 'Y' }: BinTooltipProps) {
  return (
    <div
      className="absolute pointer-events-none z-50
        bg-white/[0.06] backdrop-blur-xl
        border border-white/[0.12] rounded-xl px-3.5 py-2.5 text-xs
        shadow-xl shadow-black/50 transition-all duration-200"
      style={{
        left: x,
        top: y - 8,
        transform: 'translate(-50%, -100%)',
        opacity: bin ? 1 : 0,
        scale: bin ? '1' : '0.95',
      }}
    >
      {bin && (
        <>
          <div className="font-heading font-semibold text-m-text-primary mb-1">
            Bin #{bin.binId}
            {bin.isActive && (
              <span className="ml-2 text-m-accent text-[10px] font-mono">ACTIVE</span>
            )}
          </div>
          <div className="text-m-text-secondary font-mono tabular-nums">
            Price: {formatPriceNumber(bin.price)}
          </div>
          {bin.valueY != null && bin.valueY > 0 && (
            <div className="text-m-accent font-mono tabular-nums font-semibold mb-2">
              ${bin.valueY < 0.01 ? bin.valueY.toFixed(6) : bin.valueY.toFixed(2)}
            </div>
          )}
          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5">
            <span className="text-m-accent">{tokenXSymbol}:</span>
            <span className="text-right font-mono tabular-nums text-m-text-primary">
              {formatAmount(bin.liquidityX)}
            </span>
            <span className="text-m-accent-hot">{tokenYSymbol}:</span>
            <span className="text-right font-mono tabular-nums text-m-text-primary">
              {formatAmount(bin.liquidityY)}
            </span>
            {(bin.shiftLiquidityX > 0 || bin.shiftLiquidityY > 0) && (
              <>
                <span className="text-m-accent/60">{tokenXSymbol} (shift):</span>
                <span className="text-right font-mono text-m-text-secondary tabular-nums">
                  {formatAmount(bin.shiftLiquidityX)}
                </span>
                <span className="text-m-accent-hot/60">{tokenYSymbol} (shift):</span>
                <span className="text-right font-mono text-m-text-secondary tabular-nums">
                  {formatAmount(bin.shiftLiquidityY)}
                </span>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
