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
import { TokenLogo, TOKEN_COLORS, DEFAULT_GRADIENT } from '@/components/ui/TokenLogo';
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

  const upperX = symbolX.toUpperCase();
  const upperY = symbolY.toUpperCase();
  const [cX1] = TOKEN_COLORS[upperX] || DEFAULT_GRADIENT;
  const [cY1] = TOKEN_COLORS[upperY] || DEFAULT_GRADIENT;

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-4">
        {/* Overlapping token logos with glow */}
        <div className="relative flex items-center">
          <div
            className="absolute blur-2xl opacity-25 rounded-full"
            style={{
              background: `linear-gradient(135deg, ${cX1}, ${cY1})`,
              width: 72,
              height: 48,
              top: -2,
              left: -8,
            }}
          />
          <div className="relative z-10">
            <TokenLogo symbol={symbolX} size="xl" />
          </div>
          <div className="relative z-20 -ml-4">
            <TokenLogo symbol={symbolY} size="xl" />
          </div>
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
