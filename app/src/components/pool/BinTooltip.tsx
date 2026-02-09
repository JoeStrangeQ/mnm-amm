'use client';

import type { ChartBin } from '@/types';
import { formatPriceNumber } from '@/lib/format';

interface BinTooltipProps {
  bin: ChartBin | null;
  x: number;
  y: number;
}

export function BinTooltip({ bin, x, y }: BinTooltipProps) {
  return (
    <div
      className="absolute pointer-events-none z-50
        bg-v-surface-raised/95 backdrop-blur-md
        border border-v-border-active rounded-xl px-3.5 py-2.5 text-xs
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
          <div className="font-heading font-semibold text-v-text-primary mb-1">
            Bin #{bin.binId}
            {bin.isActive && (
              <span className="ml-2 text-v-accent text-[10px] font-mono">ACTIVE</span>
            )}
          </div>
          <div className="text-v-text-secondary mb-2 font-mono tabular-nums">
            Price: {formatPriceNumber(bin.price)}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5">
            <span className="text-v-accent">Liq X:</span>
            <span className="text-right font-mono tabular-nums text-v-text-primary">
              {bin.liquidityX.toLocaleString()}
            </span>
            <span className="text-v-accent-hot">Liq Y:</span>
            <span className="text-right font-mono tabular-nums text-v-text-primary">
              {bin.liquidityY.toLocaleString()}
            </span>
            {(bin.shiftLiquidityX > 0 || bin.shiftLiquidityY > 0) && (
              <>
                <span className="text-v-accent/60">Shift X:</span>
                <span className="text-right font-mono text-v-text-secondary tabular-nums">
                  {bin.shiftLiquidityX.toLocaleString()}
                </span>
                <span className="text-v-accent-hot/60">Shift Y:</span>
                <span className="text-right font-mono text-v-text-secondary tabular-nums">
                  {bin.shiftLiquidityY.toLocaleString()}
                </span>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
