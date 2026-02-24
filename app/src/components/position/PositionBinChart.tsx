'use client';

import { useMemo } from 'react';
import BN from 'bn.js';
import type { Position, PoolState } from '@sdk/types';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import { formatPriceNumber, getTokenSymbol } from '@/lib/format';
import { KNOWN_DECIMALS } from '@/lib/constants';

interface PositionBinChartProps {
  position: Position;
  pool: PoolState;
}

interface BinData {
  binId: number;
  price: number;
  amountX: number;
  amountY: number;
  valueY: number;
  isActive: boolean;
}

export function PositionBinChart({ position, pool }: PositionBinChartProps) {
  const decX = KNOWN_DECIMALS[pool.tokenMintX.toBase58()] ?? 9;
  const decY = KNOWN_DECIMALS[pool.tokenMintY.toBase58()] ?? 6;
  const decimalMultiplier = Math.pow(10, decX - decY);
  const symX = getTokenSymbol(pool.tokenMintX.toBase58());
  const symY = getTokenSymbol(pool.tokenMintY.toBase58());

  const { bins, maxValue } = useMemo(() => {
    const bins: BinData[] = [];
    let maxVal = 0;

    // crank_shift V2 updates lower/upper_bin_id, so position data is current
    for (let i = 0; i <= position.upperBinId - position.lowerBinId; i++) {
      const binId = position.lowerBinId + i;
      const liqX = position.liquidityX[i] || new BN(0);
      const liqY = position.liquidityY[i] || new BN(0);
      const price = priceToDecimal(getPriceFromBinId(binId, pool.binStep)) * decimalMultiplier;
      const isActive = binId === pool.activeBinId;

      const amountX = liqX.isZero() ? 0 : Number(liqX.toString()) / Math.pow(10, decX);
      const amountY = liqY.isZero() ? 0 : Number(liqY.toString()) / Math.pow(10, decY);

      const valueY = amountX * price + amountY;
      if (valueY > maxVal) maxVal = valueY;

      bins.push({ binId, price, amountX, amountY, valueY, isActive });
    }

    return { bins, maxValue: maxVal };
  }, [position, pool, decX, decY, decimalMultiplier]);

  // Determine if position is out of range
  const outOfRange = useMemo(() => {
    if (bins.length === 0) return null;
    const activeBin = pool.activeBinId;
    if (activeBin < position.lowerBinId) return 'below'; // active price below range
    if (activeBin > position.upperBinId) return 'above'; // active price above range
    return null;
  }, [bins, pool.activeBinId, position.lowerBinId, position.upperBinId]);

  if (bins.length === 0 || maxValue === 0) return null;

  // Aggregate if too many bins for the compact position chart
  const displayBins = useMemo(() => {
    if (bins.length <= 64) return bins;
    const bucketSize = bins.length / 64;
    const result: BinData[] = [];
    for (let i = 0; i < 64; i++) {
      const start = Math.floor(i * bucketSize);
      const end = Math.floor((i + 1) * bucketSize);
      const slice = bins.slice(start, end);
      if (slice.length === 0) continue;
      let amountX = 0, amountY = 0, valueY = 0, priceSum = 0, isActive = false;
      for (const b of slice) {
        amountX += b.amountX;
        amountY += b.amountY;
        valueY += b.valueY;
        priceSum += b.price;
        if (b.isActive) isActive = true;
      }
      result.push({ binId: slice[0].binId, price: priceSum / slice.length, amountX, amountY, valueY, isActive });
    }
    return result;
  }, [bins]);

  return (
    <div className="space-y-1">
      {/* Out of range indicator */}
      {outOfRange && (
        <div className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-[11px] font-mono mb-2 ${
          'bg-orange-500/10 border border-orange-500/20 text-orange-400'
        }`}>
          <span>{outOfRange === 'below' ? '← ' : ' →'}</span>
          <span>Out of range — active price is {outOfRange === 'below' ? 'below' : 'above'} position</span>
        </div>
      )}
      
      {displayBins.map((b) => {
        const pct = maxValue > 0 ? (b.valueY / maxValue) * 100 : 0;
        const hasX = b.amountX > 0;
        const hasY = b.amountY > 0;

        return (
          <div key={b.binId} className="group relative">
            <div className="flex items-center gap-2 text-[10px] font-mono">
              <span className={`w-12 text-right tabular-nums ${b.isActive ? 'text-m-accent font-semibold' : 'text-m-text-tertiary'}`}>
                {formatPriceNumber(b.price)}
              </span>
              <div className="flex-1 h-3 rounded-l-sm rounded-r-md bg-white/[0.03] overflow-hidden relative">
                {hasY && (
                  <div
                    className="absolute inset-y-0 left-0 rounded-l-sm rounded-r-md bg-gradient-to-r from-[var(--m-accent-hot)] to-[#9ABB4E] opacity-70"
                    style={{ width: `${(b.amountY / (b.amountX * b.price + b.amountY || 1)) * pct}%` }}
                  />
                )}
                {hasX && (
                  <div
                    className="absolute inset-y-0 rounded-r-md bg-gradient-to-r from-[var(--m-accent)] to-[#8A4FC0] opacity-70"
                    style={{
                      left: `${hasY ? (b.amountY / (b.amountX * b.price + b.amountY || 1)) * pct : 0}%`,
                      width: `${(b.amountX * b.price / (b.amountX * b.price + b.amountY || 1)) * pct}%`,
                    }}
                  />
                )}
                {b.isActive && (
                  <div className="absolute inset-0 border border-m-accent/30 rounded-l-sm rounded-r-md" />
                )}
              </div>
              <span className="w-16 text-right tabular-nums text-m-text-secondary">
                ${b.valueY < 0.01 ? '<0.01' : b.valueY.toFixed(2)}
              </span>
            </div>
            {/* Hover detail */}
            <div className="hidden group-hover:block absolute left-16 -top-6 z-50 bg-white/[0.08] backdrop-blur-xl border border-white/[0.12] rounded-lg px-2.5 py-1.5 text-[10px] font-mono shadow-lg whitespace-nowrap">
              {b.amountX > 0 && <span className="text-m-accent">{b.amountX < 0.0001 ? '<0.0001' : b.amountX < 1 ? b.amountX.toPrecision(3) : b.amountX.toFixed(2)} {symX}</span>}
              {b.amountX > 0 && b.amountY > 0 && <span className="text-m-text-tertiary mx-1">+</span>}
              {b.amountY > 0 && <span className="text-m-accent-hot">{b.amountY < 0.01 ? '<0.01' : b.amountY.toFixed(2)} {symY}</span>}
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
        {outOfRange && (
          <span className="text-orange-400 ml-auto">Active bin: {pool.activeBinId}</span>
        )}
      </div>
    </div>
  );
}
