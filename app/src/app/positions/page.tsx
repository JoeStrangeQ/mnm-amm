'use client';

import Link from 'next/link';
import { PublicKey } from '@solana/web3.js';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { useAllPositions } from '@/hooks/useAllPositions';
import { usePool } from '@/hooks/usePool';
import BN from 'bn.js';
import { formatAddress, formatBN, getTokenSymbol } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
} from '@/lib/shift-mode';
import type { Position } from '@sdk/types';
import { TokenLogo } from '@/components/ui/TokenLogo';

function BinRangeBar({
  lowerBinId,
  upperBinId,
  activeBinId,
}: {
  lowerBinId: number;
  upperBinId: number;
  activeBinId: number | null;
}) {
  const rangeSize = upperBinId - lowerBinId + 1;
  const inRange =
    activeBinId !== null &&
    activeBinId >= lowerBinId &&
    activeBinId <= upperBinId;
  const activePos = inRange
    ? ((activeBinId! - lowerBinId) / rangeSize) * 100
    : null;
  const isBelow = activeBinId !== null && activeBinId < lowerBinId;

  return (
    <div className="mt-4 pt-3 border-t border-white/[0.06]">
      <div className="flex items-center justify-between text-xs text-m-text-tertiary mb-1.5">
        <span className="font-mono">{lowerBinId}</span>
        <span className="uppercase tracking-wider">Bin Range</span>
        <span className="font-mono">{upperBinId}</span>
      </div>
      <div className="relative h-2 rounded-full bg-white/[0.04] overflow-hidden">
        {/* Filled range */}
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background: inRange
              ? 'linear-gradient(90deg, rgba(168, 102, 221, 0.25), var(--m-accent), rgba(182, 209, 98, 0.5))'
              : 'rgba(168, 102, 221, 0.19)',
          }}
        />
        {/* Active bin marker */}
        {activePos !== null && (
          <div
            className="absolute top-0 h-full w-0.5 bg-white shadow-[0_0_6px_rgba(168,102,221,0.8)]"
            style={{ left: `${activePos}%` }}
          />
        )}
      </div>
      {activeBinId !== null && !inRange && (
        <div className={`text-xs mt-1 font-mono ${isBelow ? 'text-left' : 'text-right'}`}>
          <span className="text-m-accent-warn">
            {isBelow ? `← active bin ${activeBinId - lowerBinId} below` : `active bin ${activeBinId - upperBinId} above →`}
          </span>
        </div>
      )}
    </div>
  );
}

function PositionCard({
  position,
  positionAddress,
  poolAddress,
}: {
  position: Position;
  positionAddress: PublicKey;
  poolAddress: string;
}) {
  const { pool } = usePool(poolAddress);

  const symbolX = pool
    ? getTokenSymbol(pool.tokenMintX.toBase58())
    : 'Unknown';
  const symbolY = pool
    ? getTokenSymbol(pool.tokenMintY.toBase58())
    : 'Unknown';

  const hasLiquidity = position.liquidityX.some((s, i) => !s.isZero() || !(position.liquidityY[i] || new BN(0)).isZero());

  const activeBins = position.liquidityX.filter((s, i) => !s.isZero() || !(position.liquidityY[i] || new BN(0)).isZero()).length;

  const inRange = pool
    ? pool.activeBinId >= position.lowerBinId &&
      pool.activeBinId <= position.upperBinId
    : false;

  return (
    <Link href={`/pool/${poolAddress}`}>
      <Card className="hover:border-m-accent/20 hover:shadow-[0_0_24px_rgba(168,102,221,0.08)] hover:-translate-y-0.5 transition-all duration-flow ease-flow">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="flex -space-x-2">
              <TokenLogo symbol={symbolX} size="sm" />
              <TokenLogo symbol={symbolY} size="sm" />
            </div>
            <div>
              <span className="text-m-text-primary font-heading font-semibold">
                {symbolX} / {symbolY}
              </span>
              <div className="text-xs font-mono text-m-text-tertiary">
                {formatAddress(positionAddress.toBase58())}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {inRange ? (
              <Badge variant="success" dot>In Range</Badge>
            ) : (
              <Badge variant="warning">Out of Range</Badge>
            )}
            <Badge variant={shiftModeBadgeVariant(position.shiftMode)}>
              {shiftModeLabel(position.shiftMode)}
            </Badge>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4 text-sm">
          <div>
            <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-1">Bin Range</div>
            <div className="font-mono tabular-nums text-m-text-primary">
              {position.lowerBinId} — {position.upperBinId}
            </div>
          </div>
          <div>
            <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-1">Active Bins</div>
            <div className="font-mono tabular-nums text-m-text-primary">
              {activeBins} / {position.upperBinId - position.lowerBinId + 1}
            </div>
          </div>
          <div>
            <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-1">Status</div>
            <div className={`font-mono ${hasLiquidity ? 'text-m-accent-hot' : 'text-m-text-tertiary'}`}>
              {hasLiquidity ? 'Active' : 'Empty'}
            </div>
          </div>
        </div>

        <BinRangeBar
          lowerBinId={position.lowerBinId}
          upperBinId={position.upperBinId}
          activeBinId={pool ? pool.activeBinId : null}
        />

        {(!position.feesOwedX.isZero() || !position.feesOwedY.isZero()) && (
          <div className="mt-4 pt-3 border-t border-white/[0.06]">
            <div className="flex items-center justify-between">
              <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-1 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-m-accent-hot animate-pulse" />
                Unclaimed Fees
              </div>
            </div>
            <div className="flex gap-4 font-mono tabular-nums text-sm">
              {!position.feesOwedX.isZero() && (
                <span className="text-m-accent font-semibold">{formatBN(position.feesOwedX)} {symbolX}</span>
              )}
              {!position.feesOwedY.isZero() && (
                <span className="text-m-accent-hot font-semibold">{formatBN(position.feesOwedY)} {symbolY}</span>
              )}
            </div>
          </div>
        )}
      </Card>
    </Link>
  );
}

export default function PositionManager() {
  const { publicKey, connecting } = useWallet();
  const { setVisible } = useWalletModal();

  const { positions, loading, error } = useAllPositions();

  return (
    <div className="max-w-4xl mx-auto">
      <div
        className="mb-8 animate-slide-up"
        style={{ animationDelay: '0ms', animationFillMode: 'both' }}
      >
        <h1 className="text-3xl font-heading font-bold text-m-text-primary mb-2 flex items-center gap-3">
          Your Positions
          {positions.length > 0 && (
            <span className="px-2.5 py-0.5 rounded-full bg-m-accent/10 text-m-accent text-base font-mono font-medium">
              {positions.length}
            </span>
          )}
        </h1>
        <p className="text-m-text-secondary">
          Manage your MnM liquidity positions across all pools
        </p>
        <div className="mt-4 flex flex-wrap gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <Badge variant="default">Static</Badge>
            <span className="text-m-text-tertiary">No shifting</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge variant="success">Right</Badge>
            <span className="text-m-text-tertiary">Follows uptrend</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge variant="error">Left</Badge>
            <span className="text-m-text-tertiary">Follows downtrend</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge variant="info">Both</Badge>
            <span className="text-m-text-tertiary">Bi-directional</span>
          </div>
        </div>
      </div>

      <div
        className="animate-slide-up"
        style={{ animationDelay: '150ms', animationFillMode: 'both' }}
      >
        {!publicKey ? (
          <Card className="flex flex-col items-center py-16">
            <div className="w-16 h-16 rounded-full bg-white/[0.05] border border-white/[0.08] flex items-center justify-center mb-6">
              <svg
                className="w-7 h-7 text-m-text-tertiary"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M21 12a2.25 2.25 0 0 0-2.25-2.25H15a3 3 0 1 1-6 0H5.25A2.25 2.25 0 0 0 3 12m18 0v6a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 18v-6m18 0V9M3 12V9m18 0a2.25 2.25 0 0 0-2.25-2.25H5.25A2.25 2.25 0 0 0 3 9m18 0V6a2.25 2.25 0 0 0-2.25-2.25H5.25A2.25 2.25 0 0 0 3 6v3"
                />
              </svg>
            </div>
            <h2 className="text-m-text-primary font-heading font-semibold text-lg mb-2">
              Connect your wallet
            </h2>
            <p className="text-m-text-secondary text-sm mb-6 max-w-sm text-center">
              Connect a Solana wallet to view your active liquidity positions.
            </p>
            <Button
              size="lg"
              loading={connecting}
              onClick={() => setVisible(true)}
            >
              Connect Wallet
            </Button>
          </Card>
        ) : loading ? (
          <div className="space-y-3">
            {[0, 1].map((i) => (
              <div key={i} className="rounded-xl border border-white/[0.06] overflow-hidden h-36">
                <div className="animate-shimmer h-full w-full" />
              </div>
            ))}
          </div>
        ) : error ? (
          <Card className="text-center py-12">
            <p className="text-m-accent-danger text-sm font-mono">{error}</p>
          </Card>
        ) : positions.length > 0 ? (
          <div className="space-y-3">
            {positions.map((p) => (
              <PositionCard
                key={p.address.toBase58()}
                position={p.account}
                positionAddress={p.address}
                poolAddress={p.account.pool.toBase58()}
              />
            ))}
          </div>
        ) : (
          <Card className="flex flex-col items-center py-16">
            <div className="w-16 h-16 rounded-full bg-white/[0.05] border border-white/[0.08] flex items-center justify-center mb-6">
              <svg
                className="w-7 h-7 text-m-text-tertiary"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125"
                />
              </svg>
            </div>
            <h2 className="text-m-text-primary font-heading font-semibold text-lg mb-2">
              No positions found
            </h2>
            <p className="text-m-text-secondary text-sm mb-6 max-w-sm text-center">
              You don&apos;t have any active positions. Browse pools to add liquidity.
            </p>
            <Link href="/pools">
              <Button size="lg">
                Browse Pools &rarr;
              </Button>
            </Link>
          </Card>
        )}
      </div>
    </div>
  );
}
