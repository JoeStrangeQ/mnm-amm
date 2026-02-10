'use client';

import Link from 'next/link';
import type { PoolState } from '@sdk/types';
import { Badge } from '@/components/ui/Badge';
import { formatAddress, formatPriceNumber, getTokenSymbol } from '@/lib/format';
import { formatBinStep } from '@/lib/pool-registry';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
} from '@/lib/shift-mode';
import { TokenLogo } from '@/components/ui/TokenLogo';
import { Button } from '@/components/ui/Button';

interface PoolHeaderProps {
  pool: PoolState;
  address: string;
  activeBinPrice: number;
  priceChange24h?: number;
  volume24h?: number;
}

export function PoolHeader({
  pool,
  address,
  activeBinPrice,
  priceChange24h,
  volume24h,
}: PoolHeaderProps) {
  const symbolX = getTokenSymbol(pool.tokenMintX.toBase58(), 'Token X');
  const symbolY = getTokenSymbol(pool.tokenMintY.toBase58(), 'Token Y');

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-4">
        <div className="flex -space-x-2">
          <TokenLogo symbol={symbolX} size="lg" />
          <TokenLogo symbol={symbolY} size="lg" />
        </div>
        <div>
          <h1 className="text-2xl font-heading font-bold tracking-tight text-m-text-primary">
            {symbolX} / {symbolY}
          </h1>
          <p className="text-sm text-m-text-tertiary mt-0.5 font-mono tracking-wide">
            {formatAddress(address)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge>{formatBinStep(pool.binStep)}</Badge>
          <Badge variant={shiftModeBadgeVariant(pool.shiftDefaultMode)}>
            {shiftModeLabel(pool.shiftDefaultMode)}
          </Badge>
          {pool.isPaused && <Badge variant="error">Paused</Badge>}
        </div>
      </div>

      <div className="flex items-center gap-6">
        <div className="text-right">
          <div className="text-xs text-m-text-tertiary uppercase tracking-wider">Price</div>
          <div className="text-2xl font-mono font-semibold tabular-nums gradient-text stat-value">
            {formatPriceNumber(activeBinPrice)}
          </div>
        </div>
        {priceChange24h !== undefined && (
          <div className="text-right">
            <div className="text-xs text-m-text-tertiary uppercase tracking-wider">24h</div>
            <div
              className={`text-lg font-mono font-semibold tabular-nums ${
                priceChange24h >= 0 ? 'text-m-accent-hot' : 'text-m-accent-danger'
              }`}
            >
              {priceChange24h >= 0 ? '+' : ''}
              {priceChange24h.toFixed(2)}%
            </div>
          </div>
        )}
        {volume24h !== undefined && (
          <div className="text-right">
            <div className="text-xs text-m-text-tertiary uppercase tracking-wider">Volume</div>
            <div className="text-lg font-mono font-semibold tabular-nums text-m-text-primary">
              ${volume24h.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </div>
          </div>
        )}
        <Link href={`/pool/${address}/position`}>
          <Button size="sm" variant="primary">
            Manage Positions
          </Button>
        </Link>
      </div>
    </div>
  );
}
