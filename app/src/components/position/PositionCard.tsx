'use client';

import { useState, useMemo } from 'react';
import { PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import type { Position, PoolState, BinArray } from '@sdk/types';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ClaimFeesButton } from './ClaimFeesButton';
import { formatAddress, formatBN, formatPriceNumber, getTokenSymbol } from '@/lib/format';
import { KNOWN_DECIMALS } from '@/lib/constants';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
} from '@/lib/shift-mode';

interface PositionCardProps {
  position: Position;
  address: PublicKey;
  pool: PoolState;
  poolAddress: PublicKey;
  binArray?: BinArray | null;
  onRefresh: () => void;
  onRemove: () => void;
  /** Whether the connected wallet owns this position */
  isOwner?: boolean;
}

interface BinDetail {
  binId: number;
  price: number;
  shares: BN;
  isActive: boolean;
}

export function PositionCard({
  position,
  address,
  pool,
  poolAddress,
  binArray,
  onRefresh,
  onRemove,
  isOwner = true,
}: PositionCardProps) {
  const [expanded, setExpanded] = useState(false);

  // Decimal adjustment for human-readable prices
  const decX = KNOWN_DECIMALS[pool.tokenMintX.toBase58()] ?? 9;
  const decY = KNOWN_DECIMALS[pool.tokenMintY.toBase58()] ?? 6;
  const decimalMultiplier = Math.pow(10, decX - decY);

  const lowerPrice = priceToDecimal(
    getPriceFromBinId(position.lowerBinId, pool.binStep)
  ) * decimalMultiplier;
  const upperPrice = priceToDecimal(
    getPriceFromBinId(position.upperBinId, pool.binStep)
  ) * decimalMultiplier;

  const binDetails = useMemo<BinDetail[]>(() => {
    const details: BinDetail[] = [];
    for (let i = 0; i <= position.upperBinId - position.lowerBinId; i++) {
      const binId = position.lowerBinId + i;
      const shares = position.liquidityShares[i] || new BN(0);
      details.push({
        binId,
        price: priceToDecimal(getPriceFromBinId(binId, pool.binStep)) * decimalMultiplier,
        shares,
        isActive: binId === pool.activeBinId,
      });
    }
    return details;
  }, [position, pool.binStep, pool.activeBinId, decimalMultiplier]);

  // Compute exact position value using bin array data
  // userFraction = userShares / binTotalShares, where binTotalShares = binLiqX + binLiqY
  // userAmountX = binLiqX * userFraction, userAmountY = binLiqY * userFraction
  const { totalX, totalY, valueQuote } = useMemo(() => {
    let tX = 0;
    let tY = 0;

    for (const d of binDetails) {
      const rawShares = d.shares.isZero() ? 0 : Number(d.shares.toString());
      if (rawShares === 0) continue;

      // Try to get exact amounts from bin array data
      if (binArray) {
        const innerIndex = ((d.binId % 64) + 64) % 64; // Euclidean mod
        const expectedArrayIndex = d.binId >= 0
          ? Math.floor(d.binId / 64)
          : -Math.floor((-d.binId + 63) / 64);

        if (expectedArrayIndex === binArray.index && binArray.bins[innerIndex]) {
          const bin = binArray.bins[innerIndex];
          const binLiqX = bin.liquidityX.isZero() ? 0 : Number(bin.liquidityX.toString());
          const binLiqY = bin.liquidityY.isZero() ? 0 : Number(bin.liquidityY.toString());
          const binTotal = binLiqX + binLiqY;

          if (binTotal > 0) {
            const fraction = rawShares / binTotal;
            tX += (binLiqX * fraction) / Math.pow(10, decX);
            tY += (binLiqY * fraction) / Math.pow(10, decY);
            continue;
          }
        }
      }

      // Fallback when bin array not available: use position-only heuristic
      if (d.binId > pool.activeBinId) {
        tX += rawShares / Math.pow(10, decX);
      } else if (d.binId < pool.activeBinId) {
        tY += rawShares / Math.pow(10, decY);
      } else {
        // Active bin without bin data — rough 50/50 by value
        tX += rawShares / 2 / Math.pow(10, decX);
        tY += rawShares / 2 / Math.pow(10, decY);
      }
    }

    // Value in quote token (Y) terms: X valued at active price + Y
    const activeBinPrice = priceToDecimal(
      getPriceFromBinId(pool.activeBinId, pool.binStep)
    ) * decimalMultiplier;
    const val = tX * activeBinPrice + tY;
    return { totalX: tX, totalY: tY, valueQuote: val };
  }, [binDetails, binArray, pool.activeBinId, pool.binStep, decX, decY, decimalMultiplier]);

  const maxShares = useMemo(() => {
    let max = new BN(0);
    for (const d of binDetails) {
      if (d.shares.gt(max)) max = d.shares;
    }
    return max;
  }, [binDetails]);

  const sharePercent = (shares: BN) => {
    if (maxShares.isZero()) return 0;
    // Use number approximation for bar widths
    return shares.muln(100).div(maxShares).toNumber();
  };

  return (
    <Card className="p-5 hover:border-m-accent/15 transition-all duration-flow">
      {/* Header: address + shift badge */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-m-text-tertiary font-mono">
            {formatAddress(address.toBase58())}
          </span>
          {!isOwner && (
            <span className="text-[10px] text-m-text-tertiary">
              Owner: {formatAddress(position.owner.toBase58())}
            </span>
          )}
        </div>
        <Badge variant={shiftModeBadgeVariant(position.shiftMode)}>
          {shiftModeLabel(position.shiftMode)}
        </Badge>
      </div>

      {/* Position value */}
      {valueQuote > 0 && (
        <div className="mb-4 flex items-baseline gap-3">
          <div>
            <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-0.5">Position Value</div>
            <div className="text-xl font-mono font-bold text-m-text-primary tabular-nums">
              {valueQuote < 0.01 ? valueQuote.toFixed(6) : valueQuote.toFixed(2)} {getTokenSymbol(pool.tokenMintY.toBase58())}
            </div>
          </div>
          <div className="flex gap-4 text-xs text-m-text-secondary font-mono">
            {totalX > 0 && (
              <span>{totalX < 0.001 ? totalX.toFixed(6) : totalX.toFixed(4)} {getTokenSymbol(pool.tokenMintX.toBase58())}</span>
            )}
            {totalY > 0 && (
              <span>{totalY < 0.01 ? totalY.toFixed(6) : totalY.toFixed(2)} {getTokenSymbol(pool.tokenMintY.toBase58())}</span>
            )}
          </div>
        </div>
      )}

      {/* Price & bin range — clickable to expand */}
      <button
        className="w-full text-left"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="mb-4">
          <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-1">Price Range</div>
          <div className="font-mono font-medium text-m-text-primary">
            {formatPriceNumber(lowerPrice)} — {formatPriceNumber(upperPrice)}
          </div>
        </div>
        <div className="flex items-center gap-1.5 mb-4 text-xs text-m-accent">
          <svg
            width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
            className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
          >
            <path d="M3 4.5l3 3 3-3"/>
          </svg>
          {expanded ? 'Hide' : 'Show'} bin details
        </div>
      </button>

      {/* ── Expanded: per-bin detail ────────── */}
      {expanded && (
        <div className="mb-4 rounded-xl bg-white/[0.02] border border-white/[0.06] overflow-hidden">
          {/* Table header */}
          <div className="grid grid-cols-[60px_1fr_1fr_1fr] gap-2 px-3 py-2 border-b border-white/[0.06] text-[10px] text-m-text-tertiary uppercase tracking-wider">
            <div>Bin</div>
            <div>Price</div>
            <div>Shares</div>
            <div>Distribution</div>
          </div>
          {/* Bin rows */}
          <div className="max-h-64 overflow-y-auto">
            {binDetails.map((d) => (
              <div
                key={d.binId}
                className={`grid grid-cols-[60px_1fr_1fr_1fr] gap-2 px-3 py-1.5 text-xs items-center ${
                  d.isActive
                    ? 'bg-m-accent/10 border-l-2 border-m-accent'
                    : 'border-l-2 border-transparent'
                } ${d.shares.isZero() ? 'opacity-40' : ''}`}
              >
                <div className="font-mono text-m-text-secondary">
                  {d.binId}
                  {d.isActive && (
                    <span className="ml-1 text-[9px] text-m-accent font-semibold">*</span>
                  )}
                </div>
                <div className="font-mono text-m-text-primary">
                  {formatPriceNumber(d.price)}
                </div>
                <div className="font-mono text-m-text-primary tabular-nums">
                  {d.shares.isZero() ? '—' : formatBN(d.shares, 0)}
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1.5 rounded-full bg-white/[0.04] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${d.isActive ? 'bg-m-accent' : 'bg-m-accent/50'}`}
                      style={{ width: `${sharePercent(d.shares)}%` }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Fees section - prominent (only for owner) */}
      {isOwner && (!position.feesOwedX.isZero() || !position.feesOwedY.isZero()) && (
        <div className="rounded-xl bg-m-accent/5 border border-m-accent/15 p-4 mb-4">
          <div className="flex items-center justify-between mb-3">
            <div className="text-xs text-m-text-secondary uppercase tracking-wider flex items-center gap-1.5">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <circle cx="7" cy="7" r="5.5"/>
                <path d="M7 4v3l2 1.5"/>
              </svg>
              Unclaimed Fees
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <div className="text-lg font-mono font-semibold tabular-nums text-m-accent">
                {formatBN(position.feesOwedX)}
              </div>
              <div className="text-[10px] text-m-text-tertiary uppercase">
                {getTokenSymbol(pool.tokenMintX.toBase58())}
              </div>
            </div>
            <div>
              <div className="text-lg font-mono font-semibold tabular-nums text-m-accent-hot">
                {formatBN(position.feesOwedY)}
              </div>
              <div className="text-[10px] text-m-text-tertiary uppercase">
                {getTokenSymbol(pool.tokenMintY.toBase58())}
              </div>
            </div>
          </div>
          <ClaimFeesButton
            pool={poolAddress}
            position={position}
            mintX={pool.tokenMintX}
            mintY={pool.tokenMintY}
            onSuccess={onRefresh}
          />
        </div>
      )}

      {/* Actions (only for owner) */}
      {isOwner && (
        <div className="flex gap-2">
          {(position.feesOwedX.isZero() && position.feesOwedY.isZero()) && (
            <ClaimFeesButton
              pool={poolAddress}
              position={position}
              mintX={pool.tokenMintX}
              mintY={pool.tokenMintY}
              onSuccess={onRefresh}
            />
          )}
          <Button variant="ghost" size="sm" className="text-m-accent-danger hover:text-m-accent-danger" onClick={onRemove}>
            Remove
          </Button>
        </div>
      )}
    </Card>
  );
}
