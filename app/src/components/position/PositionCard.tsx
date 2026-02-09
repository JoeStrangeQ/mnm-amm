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
    <Card className="p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm text-m-text-tertiary">
          {formatAddress(address.toBase58())}
        </span>
        <Badge variant={shiftModeBadgeVariant(position.shiftMode)}>
          {shiftModeLabel(position.shiftMode)}
        </Badge>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <div className="text-xs text-m-text-tertiary">Bin Range</div>
          <div className="font-medium">
            {position.lowerBinId} — {position.upperBinId}
          </div>
        </div>
        <div>
          <div className="text-xs text-m-text-tertiary">Price Range</div>
          <div className="font-medium">
            {formatPriceNumber(lowerPrice)} — {formatPriceNumber(upperPrice)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-4">
        <div>
          <div className="text-xs text-m-text-tertiary">Fees X</div>
          <div className="text-sm text-m-accent-hot">
            {formatBN(position.feesOwedX)}
          </div>
        </div>
        <div>
          <div className="text-xs text-m-text-tertiary">Fees Y</div>
          <div className="text-sm text-m-accent">
            {formatBN(position.feesOwedY)}
          </div>
        </div>
      </div>

      <div className="flex gap-2">
        <ClaimFeesButton
          pool={poolAddress}
          position={position}
          mintX={pool.tokenMintX}
          mintY={pool.tokenMintY}
          onSuccess={onRefresh}
        />
        <Button variant="ghost" size="sm" className="text-m-accent-danger hover:text-m-accent-danger" onClick={onRemove}>
          Remove
        </Button>
      </div>
    </Card>
  );
}
