'use client';

import { useMemo } from 'react';
import BN from 'bn.js';
import type { Position, PoolState, BinArray } from '@sdk/types';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import { formatPriceNumber, getTokenSymbol } from '@/lib/format';
import { KNOWN_DECIMALS } from '@/lib/constants';

interface PositionBinChartProps {
  position: Position;
  pool: PoolState;
  binArray?: BinArray | null;
}

interface BinData {
  binId: number;
  price: number;
  amountX: number;
  amountY: number;
  valueY: number;
  isActive: boolean;
}

export function PositionBinChart({ position, pool, binArray }: PositionBinChartProps) {
  const decX = KNOWN_DECIMALS[pool.tokenMintX.toBase58()] ?? 9;
  const decY = KNOWN_DECIMALS[pool.tokenMintY.toBase58()] ?? 6;
  const decimalMultiplier = Math.pow(10, decX - decY);
  const symX = getTokenSymbol(pool.tokenMintX.toBase58());
  const symY = getTokenSymbol(pool.tokenMintY.toBase58());

  const { bins, maxValue } = useMemo(() => {
    const bins: BinData[] = [];
    let maxVal = 0;

    for (let i = 0; i <= position.upperBinId - position.lowerBinId; i++) {
      const binId = position.lowerBinId + i;
      const shares = position.liquidityShares[i] || new BN(0);
      const rawShares = shares.isZero() ? 0 : Number(shares.toString());
      const price = priceToDecimal(getPriceFromBinId(binId, pool.binStep)) * decimalMultiplier;
      const isActive = binId === pool.activeBinId;

      let amountX = 0;
      let amountY = 0;

      if (rawShares > 0) {
        if (binId > pool.activeBinId) {
          // Above active: only X
          amountX = rawShares / Math.pow(10, decX);
        } else if (binId < pool.activeBinId) {
          // Below active: only Y
          amountY = rawShares / Math.pow(10, decY);
        } else {
          // Active bin: determine deposit direction from position's other bins
          let xBins = 0, yBins = 0;
          for (let j = 0; j <= position.upperBinId - position.lowerBinId; j++) {
            const bId = position.lowerBinId + j;
            const s = position.liquidityShares[j] || new BN(0);
            if (s.isZero()) continue;
            if (bId > pool.activeBinId) xBins++;
            else if (bId < pool.activeBinId) yBins++;
          }
          if (xBins > 0 && yBins === 0) {
            amountX = rawShares / Math.pow(10, decX);
          } else if (yBins > 0 && xBins === 0) {
            amountY = rawShares / Math.pow(10, decY);
          } else if (xBins >= yBins) {
            amountX = rawShares / Math.pow(10, decX);
          } else {
            amountY = rawShares / Math.pow(10, decY);
          }
        }
      }

      const valueY = amountX * price + amountY;
      if (valueY > maxVal) maxVal = valueY;

      bins.push({ binId, price, amountX, amountY, valueY, isActive });
    }

    return { bins, maxValue: maxVal };
  }, [position, pool, binArray, decX, decY, decimalMultiplier]);

  if (bins.length === 0 || maxValue === 0) return null;

  const BAR_H = 48;

  return (
    <div className="space-y-1">
      {bins.map((b) => {
        const pct = maxValue > 0 ? (b.valueY / maxValue) * 100 : 0;
        const hasX = b.amountX > 0;
        const hasY = b.amountY > 0;

        return (
          <div key={b.binId} className="group relative">
            <div className="flex items-center gap-2 text-[10px] font-mono">
              <span className={`w-12 text-right tabular-nums ${b.isActive ? 'text-m-accent font-semibold' : 'text-m-text-tertiary'}`}>
                {formatPriceNumber(b.price)}
              </span>
              <div className="flex-1 h-3 rounded-sm bg-white/[0.03] overflow-hidden relative">
                {hasY && (
                  <div
                    className="absolute inset-y-0 left-0 rounded-sm bg-gradient-to-r from-[var(--m-accent-hot)] to-[#9ABB4E] opacity-70"
                    style={{ width: `${(b.amountY / (b.amountX * b.price + b.amountY || 1)) * pct}%` }}
                  />
                )}
                {hasX && (
                  <div
                    className="absolute inset-y-0 rounded-sm bg-gradient-to-r from-[var(--m-accent)] to-[#8A4FC0] opacity-70"
                    style={{
                      left: `${hasY ? (b.amountY / (b.amountX * b.price + b.amountY || 1)) * pct : 0}%`,
                      width: `${(b.amountX * b.price / (b.amountX * b.price + b.amountY || 1)) * pct}%`,
                    }}
                  />
                )}
                {b.isActive && (
                  <div className="absolute inset-0 border border-m-accent/30 rounded-sm" />
                )}
              </div>
              <span className="w-16 text-right tabular-nums text-m-text-secondary">
                ${b.valueY < 0.01 ? b.valueY.toFixed(4) : b.valueY.toFixed(2)}
              </span>
            </div>
            {/* Hover detail */}
            <div className="hidden group-hover:block absolute left-16 -top-6 z-50 bg-white/[0.08] backdrop-blur-xl border border-white/[0.12] rounded-lg px-2.5 py-1.5 text-[10px] font-mono shadow-lg whitespace-nowrap">
              {b.amountX > 0 && <span className="text-m-accent">{b.amountX < 0.001 ? b.amountX.toFixed(6) : b.amountX.toFixed(4)} {symX}</span>}
              {b.amountX > 0 && b.amountY > 0 && <span className="text-m-text-tertiary mx-1">+</span>}
              {b.amountY > 0 && <span className="text-m-accent-hot">{b.amountY < 0.01 ? b.amountY.toFixed(6) : b.amountY.toFixed(2)} {symY}</span>}
            </div>
          </div>
        );
      })}
      {/* Legend */}
      <div className="flex items-center gap-3 pt-1 text-[9px] text-m-text-tertiary">
        <span className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-sm bg-gradient-to-r from-[var(--m-accent)] to-[#8A4FC0]" />
          {symX}
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-sm bg-gradient-to-r from-[var(--m-accent-hot)] to-[#9ABB4E]" />
          {symY}
        </span>
      </div>
    </div>
  );
}
