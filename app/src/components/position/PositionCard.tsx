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
import { MigratePositionButton } from './MigratePositionButton';
import { PositionBinChart } from './PositionBinChart';
import { formatAddress, formatBN, formatPriceNumber, formatValue, getTokenSymbol } from '@/lib/format';
import { KNOWN_DECIMALS } from '@/lib/constants';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
} from '@/lib/shift-mode';
import { useQuoteTokenUsdPrice, computeValueInQuote } from '@/hooks/useTokenPrices';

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

  // Determine effective range — where liquidity actually is (may differ from position range after shifts)
  const effectiveRange = useMemo(() => {
    if (binArray && position.shiftMode !== 0) {
      let minBin = Infinity;
      let maxBin = -Infinity;
      for (let i = 0; i < 64; i++) {
        const bin = binArray.bins[i];
        if (!bin) continue;
        const lx = Number((bin.liquidityX || new BN(0)).toString());
        const ly = Number((bin.liquidityY || new BN(0)).toString());
        if (lx > 0 || ly > 0) {
          const globalBinId = binArray.index * 64 + i;
          if (globalBinId < minBin) minBin = globalBinId;
          if (globalBinId > maxBin) maxBin = globalBinId;
        }
      }
      if (minBin !== Infinity) {
        return { lower: minBin, upper: maxBin, shifted: minBin !== position.lowerBinId || maxBin !== position.upperBinId };
      }
    }
    return { lower: position.lowerBinId, upper: position.upperBinId, shifted: false };
  }, [binArray, position, pool]);

  const lowerPrice = priceToDecimal(
    getPriceFromBinId(effectiveRange.lower, pool.binStep)
  ) * decimalMultiplier;
  const upperPrice = priceToDecimal(
    getPriceFromBinId(effectiveRange.upper, pool.binStep)
  ) * decimalMultiplier;

  const binDetails = useMemo<BinDetail[]>(() => {
    const details: BinDetail[] = [];
    
    // If we have bin array data, show ALL bins with liquidity (including shifted ones)
    if (binArray) {
      for (let i = 0; i < 64; i++) {
        const binId = binArray.index * 64 + i;
        const bin = binArray.bins[i];
        if (!bin) continue;
        const liqX = bin.liquidityX || new BN(0);
        const liqY = bin.liquidityY || new BN(0);
        if (liqX.isZero() && liqY.isZero()) continue;
        
        details.push({
          binId,
          price: priceToDecimal(getPriceFromBinId(binId, pool.binStep)) * decimalMultiplier,
          shares: liqX.add(liqY),
          isActive: binId === pool.activeBinId,
        });
      }
    } else {
      // Fallback to position's stored values
      for (let i = 0; i <= position.upperBinId - position.lowerBinId; i++) {
        const binId = position.lowerBinId + i;
        const liqX = position.liquidityX[i] || new BN(0);
        const liqY = position.liquidityY[i] || new BN(0);
        const shares = liqX.add(liqY);
        details.push({
          binId,
          price: priceToDecimal(getPriceFromBinId(binId, pool.binStep)) * decimalMultiplier,
          shares,
          isActive: binId === pool.activeBinId,
        });
      }
    }
    return details;
  }, [position, binArray, pool.binStep, pool.activeBinId, decimalMultiplier]);

  // Position value — use actual bin data when available (shift-aware)
  // Position's liquidityX/Y arrays are stale after shifts; bin data is ground truth
  const { totalX, totalY, hasShifted } = useMemo(() => {
    let tX = 0;
    let tY = 0;
    let shifted = false;

    if (binArray) {
      // Use actual bin liquidity weighted by position's share of each bin
      for (let i = 0; i <= position.upperBinId - position.lowerBinId; i++) {
        const binId = position.lowerBinId + i;
        const innerIdx = ((binId % 64) + 64) % 64;
        if (binArray.index * 64 <= binId && binId < (binArray.index + 1) * 64) {
          const bin = binArray.bins[innerIdx];
          if (!bin) continue;
          const binLiqX = Number((bin.liquidityX || new BN(0)).toString());
          const binLiqY = Number((bin.liquidityY || new BN(0)).toString());
          const totalShares = Number((bin.totalShares || new BN(0)).toString());
          const posShares = Number((position.liquidityX[i] || new BN(0)).add(position.liquidityY[i] || new BN(0)).toString());
          
          if (totalShares > 0 && posShares > 0) {
            const fraction = posShares / totalShares;
            tX += (binLiqX * fraction) / Math.pow(10, decX);
            tY += (binLiqY * fraction) / Math.pow(10, decY);
          }
        }
      }
      
      // Check if liquidity has shifted beyond original range
      // Look for bins outside position range that have shift liquidity
      for (let i = 0; i < 64; i++) {
        const globalBinId = binArray.index * 64 + i;
        if (globalBinId > position.upperBinId || globalBinId < position.lowerBinId) {
          const bin = binArray.bins[i];
          if (bin) {
            const shX = Number((bin.shiftLiquidityX || new BN(0)).toString());
            const shY = Number((bin.shiftLiquidityY || new BN(0)).toString());
            if (shX > 0 || shY > 0) shifted = true;
          }
        }
      }
    } else {
      // Fallback: use position's stored values (stale after shifts)
      for (let i = 0; i <= position.upperBinId - position.lowerBinId; i++) {
        const liqX = position.liquidityX[i] || new BN(0);
        const liqY = position.liquidityY[i] || new BN(0);
        if (!liqX.isZero()) tX += Number(liqX.toString()) / Math.pow(10, decX);
        if (!liqY.isZero()) tY += Number(liqY.toString()) / Math.pow(10, decY);
      }
    }

    return { totalX: tX, totalY: tY, hasShifted: shifted };
  }, [position, binArray, decX, decY]);

  // Value in quote token (from pool's own price — no external dependency)
  const poolPrice = useMemo(() => {
    return priceToDecimal(getPriceFromBinId(pool.activeBinId, pool.binStep)) * decimalMultiplier;
  }, [pool.activeBinId, pool.binStep, decimalMultiplier]);
  const valueInQuote = computeValueInQuote(totalX, totalY, poolPrice);

  // Optional USD conversion (only needs quote token's USD price)
  const mintYStr = pool.tokenMintY.toBase58();
  const quoteUsdPrice = useQuoteTokenUsdPrice(mintYStr);
  const usdValue = quoteUsdPrice != null ? valueInQuote * quoteUsdPrice : null;
  const quoteSymbol = getTokenSymbol(mintYStr);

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
        <div className="flex items-center gap-1.5">
          {position.shiftMode !== 0 && position.distributionWeights?.some((w: number) => w > 0) ? (
            <Badge variant="info" size="sm">
              <span className="flex items-center gap-1">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                Auto-shifting {shiftModeLabel(position.shiftMode)}
              </span>
            </Badge>
          ) : (
            <Badge variant={shiftModeBadgeVariant(position.shiftMode)}>
              {shiftModeLabel(position.shiftMode)}
            </Badge>
          )}
          {position.shiftMode !== 0 && position.centerBinId !== 0 && (() => {
            const drift = pool.activeBinId - position.centerBinId;
            if (drift === 0) return null;
            const absDrift = Math.abs(drift);
            const variant = absDrift <= 3 ? 'success' : absDrift <= 7 ? 'warning' : 'error';
            const sign = drift > 0 ? '+' : '';
            return (
              <span title="Position will automatically follow price">
                <Badge variant={variant} size="sm" dot>
                  Drift: {sign}{drift} bins
                </Badge>
              </span>
            );
          })()}
        </div>
      </div>

      {/* Position value */}
      {(totalX > 0 || totalY > 0) && (
        <div className="mb-4 flex items-baseline gap-3">
          <div>
            <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-0.5">Position Value</div>
            <div className="text-xl font-mono font-bold text-m-text-primary tabular-nums">
              {formatValue(valueInQuote)} {quoteSymbol}
            </div>
            {usdValue != null && (
              <div className="text-xs font-mono text-m-text-secondary mt-0.5">
                ≈ ${usdValue < 0.01 ? usdValue.toFixed(4) : usdValue.toFixed(2)} USD
              </div>
            )}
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

      {/* Shift status indicator */}
      {position.shiftMode !== 0 && (
        <div className={`mb-4 rounded-lg px-3 py-2 text-xs font-mono ${
          effectiveRange.shifted 
            ? 'bg-green-500/10 border border-green-500/20 text-green-400' 
            : 'bg-m-accent/5 border border-m-accent/10 text-m-text-secondary'
        }`}>
          {effectiveRange.shifted ? (
            <>
              <div className="flex items-center gap-2 mb-1">
                <span>⟫</span>
                <span className="font-semibold">Position shifted</span>
              </div>
              <div className="text-[11px] space-y-0.5">
                <div>Range: bins {effectiveRange.lower}–{effectiveRange.upper}</div>
                {position.centerBinId !== 0 && <div>Center: bin {position.centerBinId}</div>}
                <div>Active bin: {pool.activeBinId} ({formatPriceNumber(priceToDecimal(getPriceFromBinId(pool.activeBinId, pool.binStep)) * decimalMultiplier)})</div>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <span>◇</span>
              <span>Auto-shifting enabled — position follows price automatically</span>
              {position.centerBinId !== 0 && <span className="text-m-text-tertiary ml-1">(center: {position.centerBinId})</span>}
            </div>
          )}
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

      {/* ── Expanded: position bin distribution ────────── */}
      {expanded && (
        <div className="mb-4 rounded-xl bg-white/[0.02] border border-white/[0.06] p-3">
          <PositionBinChart
            position={position}
            pool={pool}
          />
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
        <div className="flex flex-col gap-3">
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
          {/* Show migrate button for v1 positions (no distribution weights) */}
          {position.distributionWeights.every((w: number) => w === 0) && (
            <MigratePositionButton
              positionAddress={address}
              poolAddress={poolAddress}
              lowerBinId={position.lowerBinId}
              accountSize={3176}
              onSuccess={onRefresh}
            />
          )}
        </div>
      )}
    </Card>
  );
}
