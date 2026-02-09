'use client';

import Link from 'next/link';
import { DEMO_POOL_ADDRESS } from '@/lib/constants';
import { usePool } from '@/hooks/usePool';
import { formatAddress, formatBN, formatPriceNumber, getTokenSymbol } from '@/lib/format';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
} from '@/lib/shift-mode';

function PoolRow({ address }: { address: string }) {
  const { pool, loading, error } = usePool(address);

  if (loading) {
    return (
      <div className="glow-card bg-m-surface border border-m-border rounded-xl p-5">
        <div className="flex items-center gap-4">
          <div className="flex -space-x-2">
            <div className="w-9 h-9 rounded-full bg-m-surface-raised border border-m-border animate-shimmer" />
            <div className="w-9 h-9 rounded-full bg-m-surface-raised border border-m-border animate-shimmer" />
          </div>
          <div className="flex-1">
            <div className="h-4 w-32 bg-m-surface-raised rounded animate-shimmer mb-2" />
            <div className="h-3 w-24 bg-m-surface-raised rounded animate-shimmer" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !pool) {
    return (
      <div className="bg-m-surface border border-m-border rounded-xl p-5">
        <p className="text-m-text-tertiary text-sm">
          Failed to load pool {formatAddress(address)}
        </p>
      </div>
    );
  }

  const symbolX = getTokenSymbol(pool.tokenMintX.toBase58(), 'Token X');
  const symbolY = getTokenSymbol(pool.tokenMintY.toBase58(), 'Token Y');
  const priceQ64 = getPriceFromBinId(pool.activeBinId, pool.binStep);
  const price = priceToDecimal(priceQ64);

  return (
    <Link href={`/pool/${address}`}>
      <div className="glow-card bg-m-surface border border-m-border rounded-xl p-5 hover:border-m-accent/20 hover:shadow-md hover:shadow-m-accent/5 hover:-translate-y-0.5 transition-all duration-flow ease-flow">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex -space-x-2">
              <div className="w-9 h-9 rounded-full bg-m-surface-raised border border-m-border flex items-center justify-center text-xs font-mono text-m-accent">
                {symbolX.slice(0, 2)}
              </div>
              <div className="w-9 h-9 rounded-full bg-m-surface-raised border border-m-border flex items-center justify-center text-xs font-mono text-m-accent-hot">
                {symbolY.slice(0, 2)}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="text-m-text-primary font-heading font-semibold">
                  {symbolX} / {symbolY}
                </span>
                <Badge variant="info">Active</Badge>
              </div>
              <span className="text-xs font-mono text-m-text-tertiary">
                {formatAddress(address)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-6">
            <div className="text-right">
              <div className="text-xs text-m-text-tertiary mb-0.5">Price</div>
              <div className="text-sm font-mono tabular-nums text-m-text-primary">
                {formatPriceNumber(price)}
              </div>
            </div>
            <div className="text-right hidden sm:block">
              <div className="text-xs text-m-text-tertiary mb-0.5">Bin Step</div>
              <div className="text-sm font-mono text-m-text-primary">{pool.binStep} bps</div>
            </div>
            <div className="text-right hidden sm:block">
              <div className="text-xs text-m-text-tertiary mb-0.5">Fee</div>
              <div className="text-sm font-mono text-m-text-primary">
                {(pool.lpFeeBps / 100).toFixed(2)}%
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-m-text-tertiary mb-0.5">Shift</div>
              <Badge variant={shiftModeBadgeVariant(pool.shiftDefaultMode)} dot={pool.shiftEnabled === 1}>
                {shiftModeLabel(pool.shiftDefaultMode)}
              </Badge>
            </div>
            <div className="text-m-text-tertiary">
              &rarr;
            </div>
          </div>
        </div>
      </div>
    </Link>
  );
}

export default function PoolExplorer() {
  return (
    <div className="max-w-4xl mx-auto">
      <div
        className="mb-8 animate-slide-up"
        style={{ animationDelay: '0ms', animationFillMode: 'both' }}
      >
        <h1 className="text-3xl font-heading font-bold text-m-text-primary mb-2">
          Pool Explorer
        </h1>
        <p className="text-m-text-secondary">
          Browse active MnM AMM pools on Devnet
        </p>
      </div>

      <div
        className="space-y-3 animate-slide-up"
        style={{ animationDelay: '150ms', animationFillMode: 'both' }}
      >
        {DEMO_POOL_ADDRESS ? (
          <PoolRow address={DEMO_POOL_ADDRESS} />
        ) : (
          <Card className="text-center py-12">
            <p className="text-m-text-secondary">
              No pools configured. Set{' '}
              <code className="font-mono text-m-accent text-xs">NEXT_PUBLIC_DEMO_POOL_ADDRESS</code>{' '}
              in your .env.local file.
            </p>
          </Card>
        )}
      </div>

      <div
        className="mt-6 animate-slide-up"
        style={{ animationDelay: '300ms', animationFillMode: 'both' }}
      >
        <Card className="text-center py-10">
          <div className="flex flex-col items-center">
            <div className="w-14 h-14 rounded-full bg-m-surface-raised border border-m-border flex items-center justify-center mb-4">
              <svg className="w-6 h-6 text-m-text-tertiary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
              </svg>
            </div>
            <p className="text-m-text-secondary text-sm font-medium mb-1">More pools coming soon</p>
            <p className="text-m-text-tertiary text-xs">New pools will appear here as they are deployed</p>
          </div>
        </Card>
      </div>
    </div>
  );
}
