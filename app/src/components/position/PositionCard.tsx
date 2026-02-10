'use client';

import { PublicKey } from '@solana/web3.js';
import type { Position, PoolState } from '@sdk/types';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ClaimFeesButton } from './ClaimFeesButton';
import { formatAddress, formatBN, formatPriceNumber } from '@/lib/format';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
} from '@/lib/shift-mode';

interface PositionCardProps {
  position: Position;
  address: PublicKey;
  pool: PoolState;
  poolAddress: PublicKey;
  onRefresh: () => void;
  onRemove: () => void;
}

export function PositionCard({
  position,
  address,
  pool,
  poolAddress,
  onRefresh,
  onRemove,
}: PositionCardProps) {
  const lowerPrice = priceToDecimal(
    getPriceFromBinId(position.lowerBinId, pool.binStep)
  );
  const upperPrice = priceToDecimal(
    getPriceFromBinId(position.upperBinId, pool.binStep)
  );

  return (
    <Card className="p-5 hover:border-m-accent/15 transition-all duration-flow">
      {/* Header: address + shift badge */}
      <div className="flex items-center justify-between mb-4">
        <span className="text-xs text-m-text-tertiary font-mono">
          {formatAddress(address.toBase58())}
        </span>
        <Badge variant={shiftModeBadgeVariant(position.shiftMode)}>
          {shiftModeLabel(position.shiftMode)}
        </Badge>
      </div>

      {/* Price & bin range */}
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div>
          <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-1">Bin Range</div>
          <div className="font-mono font-medium text-m-text-primary">
            {position.lowerBinId} — {position.upperBinId}
          </div>
        </div>
        <div>
          <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-1">Price Range</div>
          <div className="font-mono font-medium text-m-text-primary text-sm">
            {formatPriceNumber(lowerPrice)} — {formatPriceNumber(upperPrice)}
          </div>
        </div>
      </div>

      {/* Fees section - prominent */}
      {(!position.feesOwedX.isZero() || !position.feesOwedY.isZero()) && (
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
              <div className="text-[10px] text-m-text-tertiary uppercase">Token X</div>
            </div>
            <div>
              <div className="text-lg font-mono font-semibold tabular-nums text-m-accent-hot">
                {formatBN(position.feesOwedY)}
              </div>
              <div className="text-[10px] text-m-text-tertiary uppercase">Token Y</div>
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

      {/* Actions */}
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
    </Card>
  );
}
