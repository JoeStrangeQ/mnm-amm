'use client';

import { useState, useMemo, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { PublicKey } from '@solana/web3.js';
// binIdToBinArrayIndex no longer needed — pool chart loads all arrays
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import Link from 'next/link';
import { usePool } from '@/hooks/usePool';
import { useBinArrays } from '@/hooks/useBinArrays';
import { binArraysToChartData } from '@/lib/bin-utils';
import { DEMO_POOL_ADDRESS, KNOWN_DECIMALS } from '@/lib/constants';
import { formatAddress, getTokenSymbol } from '@/lib/format';
import { useTokenMeta } from '@/hooks/useTokenMeta';
import { useActiveBinPolling } from '@/hooks/useActiveBinPolling';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { PoolHeader } from '@/components/pool/PoolHeader';
import { StatsCards } from '@/components/pool/StatsCards';
import { BinChart } from '@/components/pool/BinChart';
import { SwapPanel } from '@/components/swap/SwapPanel';
import { useWallet } from '@solana/wallet-adapter-react';
import { usePositions } from '@/hooks/usePositions';
import { AddLiquidityForm } from '@/components/position/AddLiquidityForm';
import { PositionList } from '@/components/position/PositionList';
import { RemoveLiquidityForm } from '@/components/position/RemoveLiquidityForm';
import type { Position } from '@sdk/types';

function ShimmerBlock({ className = '' }: { className?: string }) {
  return (
    <div
      className={`rounded-xl border border-white/[0.06] overflow-hidden min-h-[3rem] ${className}`}
    >
      <div className="animate-shimmer h-full w-full min-h-[inherit]" />
    </div>
  );
}

export default function PoolPage() {
  const params = useParams();
  const address = params.address as string;
  const isDemo = address === DEMO_POOL_ADDRESS;

  const {
    pool,
    loading: poolLoading,
    error: poolError,
    refresh: refreshPool,
  } = usePool(address);

  const poolKey = useMemo(() => {
    try {
      return new PublicKey(address);
    } catch {
      return null;
    }
  }, [address]);

  const { binArrays, mergedBinArray: binArray, loading: binLoading, refresh: refreshBins } = useBinArrays(poolKey);

  const { activeBinId: liveActiveBinId, isLive } = useActiveBinPolling(poolKey);

  const mintXStr = pool?.tokenMintX?.toBase58();
  const mintYStr = pool?.tokenMintY?.toBase58();
  const tokenMetaX = useTokenMeta(mintXStr);
  const tokenMetaY = useTokenMeta(mintYStr);

  const { publicKey } = useWallet();
  const {
    positions,
    loading: posLoading,
    refresh: refreshPositions,
  } = usePositions(poolKey);

  const [removingPosition, setRemovingPosition] = useState<{
    position: Position;
    address: PublicKey;
  } | null>(null);

  const handleRemove = useCallback(
    (position: Position, posAddress: PublicKey) => {
      setRemovingPosition({ position, address: posAddress });
    },
    []
  );

  const handleSwapComplete = useCallback(() => {
    refreshPool();
    refreshBins();
    refreshPositions();
  }, [refreshPool, refreshBins, refreshPositions]);

  const decimalMultiplier = useMemo(() => {
    if (!pool) return 1;
    const decX = KNOWN_DECIMALS[pool.tokenMintX.toBase58()] ?? 9;
    const decY = KNOWN_DECIMALS[pool.tokenMintY.toBase58()] ?? 6;
    return Math.pow(10, decX - decY);
  }, [pool]);

  const chartData = useMemo(() => {
    if (!binArrays.length || !pool) return null;
    const dX = KNOWN_DECIMALS[pool.tokenMintX.toBase58()] ?? 9;
    const dY = KNOWN_DECIMALS[pool.tokenMintY.toBase58()] ?? 6;
    return binArraysToChartData(
      binArrays.map(a => a.binArray),
      pool.binStep, pool.activeBinId, decimalMultiplier, dX, dY
    );
  }, [binArrays, pool, decimalMultiplier]);

  const activeBinPrice = useMemo(() => {
    if (!pool) return 0;
    const priceQ64 = getPriceFromBinId(pool.activeBinId, pool.binStep);
    const rawPrice = priceToDecimal(priceQ64);
    return rawPrice * decimalMultiplier;
  }, [pool, decimalMultiplier]);

  /* ── Loading skeleton ─────────────────────────────────────── */
  if (poolLoading) {
    return (
      <div className="flex flex-col gap-4 animate-fade-in">
        <ShimmerBlock className="h-20" />
        <ShimmerBlock className="h-72" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <ShimmerBlock className="h-96" />
          <ShimmerBlock className="h-96" />
        </div>
      </div>
    );
  }

  /* ── Error state ──────────────────────────────────────────── */
  if (poolError || !pool) {
    return (
      <Card className="max-w-lg mx-auto mt-20 text-center animate-fade-in">
        <h2 className="text-xl font-heading font-semibold text-m-text-primary mb-2">
          Pool Not Found
        </h2>
        <p className="text-m-text-secondary">
          {poolError || 'Unable to load pool data. Check the address and try again.'}
        </p>
      </Card>
    );
  }

  /* ── 3-column layout ──────────────────────────────────────── */
  return (
    <div className="flex flex-col gap-4">
      {/* Breadcrumb - hide token names on mobile */}
      <nav className="flex items-center gap-2 text-sm animate-fade-in overflow-hidden">
        <Link href="/pools" className="text-m-text-tertiary hover:text-m-text-secondary transition-colors">
          Pools
        </Link>
        <span className="text-m-text-tertiary">/</span>
        <span className="text-m-text-secondary font-mono hidden sm:block">
          {pool ? `${tokenMetaX.symbol} / ${tokenMetaY.symbol}` : formatAddress(address)}
        </span>
        <span className="text-m-text-tertiary hidden sm:block">/</span>
        <span className="text-m-text-primary">Details</span>
      </nav>

      {/* Sticky header bar */}
      <div
        className="animate-slide-up -mx-1 px-1"
        style={{ animationDelay: '0ms', animationFillMode: 'both' }}
      >
        <Card variant="glass" className="bg-m-surface/90">
          <PoolHeader
            pool={pool}
            address={address}
            activeBinPrice={activeBinPrice}
          />
          {isDemo && (
            <div className="mt-3 flex items-center gap-2">
              <Badge variant="success" dot>
                Live Devnet
              </Badge>
              <span className="text-xs text-m-text-tertiary">
                Real on-chain pool with bin shifting enabled
              </span>
            </div>
          )}
        </Card>
      </div>

      {/* Liquidity Distribution Chart — full width */}
      <div
        className="animate-slide-up"
        style={{ animationDelay: '100ms', animationFillMode: 'both' }}
      >
        <Card className="min-h-0">
          <h2 className="text-base font-heading font-semibold text-m-text-primary mb-3">
            Pool Liquidity
            <span className="text-[10px] text-m-text-tertiary font-normal ml-2">Total Liquidity</span>
          </h2>
          {binLoading && !binArray ? (
            <div className="h-64 animate-shimmer rounded-lg" />
          ) : chartData ? (
            <BinChart
              bins={chartData.bins}
              maxLiquidity={chartData.maxLiquidity}
              activeBinId={pool.activeBinId}
              liveActiveBinId={liveActiveBinId}
              isLive={isLive}
              tokenXSymbol={tokenMetaX.symbol}
              tokenYSymbol={tokenMetaY.symbol}
            />
          ) : (
            <div className="flex items-center justify-center h-64 text-m-text-tertiary">
              No bin data available
            </div>
          )}
        </Card>
      </div>

      {/* Swap + Stats — symmetric 2-column grid */}
      <div
        className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-slide-up"
        style={{ animationDelay: '150ms', animationFillMode: 'both' }}
      >
        <div>
          {poolKey && (
            <SwapPanel
              pool={pool}
              poolAddress={poolKey}
              binArray={binArray}
              onSwapComplete={handleSwapComplete}
            />
          )}
        </div>
        <div>
          <StatsCards pool={pool} poolAddress={poolKey!} activeBinPrice={activeBinPrice} onRefresh={refreshPool} />
        </div>
      </div>

      {/* ── Liquidity Management ─────────────────────── */}
      {poolKey && (
        <div
          className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-slide-up"
          style={{ animationDelay: '200ms', animationFillMode: 'both' }}
        >
          {/* Add Liquidity - always visible */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <span className="w-0.5 h-5 bg-m-accent rounded-full" />
              <h2 className="text-base font-heading font-semibold text-m-text-primary">
                Add Liquidity
              </h2>
            </div>
            <AddLiquidityForm
              pool={pool}
              poolAddress={poolKey}
              onSuccess={() => {
                refreshPositions();
                refreshBins();
              }}
            />
          </div>

          {/* Your Positions - right side */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <span className="w-0.5 h-5 bg-m-accent-hot rounded-full" />
              <h2 className="text-base font-heading font-semibold text-m-text-primary flex items-center gap-2">
                Your Positions
                {positions.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-m-accent/10 text-m-accent text-xs font-mono">
                    {positions.length}
                  </span>
                )}
              </h2>
            </div>
            {!publicKey ? (
              <Card className="py-8 text-center">
                <p className="text-m-text-secondary text-sm">Connect wallet to view positions</p>
              </Card>
            ) : posLoading ? (
              <div className="space-y-3">
                {[0, 1].map((i) => (
                  <div key={i} className="rounded-xl border border-white/[0.06] overflow-hidden h-24">
                    <div className="animate-shimmer h-full w-full" />
                  </div>
                ))}
              </div>
            ) : positions.length > 0 ? (
              <div className="space-y-3">
                <PositionList
                  positions={positions}
                  pool={pool}
                  poolAddress={poolKey}
                  binArray={binArray}
                  onRefresh={refreshPositions}
                  onRemove={handleRemove}
                />
              </div>
            ) : (
              <Card className="py-8 text-center">
                <p className="text-m-text-secondary text-sm">No positions yet. Add liquidity to get started.</p>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* Liquidity Distribution Chart — full width */}
      <div
        className="animate-slide-up"
        style={{ animationDelay: '250ms', animationFillMode: 'both' }}
      >
        <Card className="min-h-0">
          <h2 className="text-base font-heading font-semibold text-m-text-primary mb-3">
            Pool Liquidity
            <span className="text-[10px] text-m-text-tertiary font-normal ml-2">Total Liquidity</span>
          </h2>
          {binLoading && !binArray ? (
            <div className="h-64 animate-shimmer rounded-lg" />
          ) : chartData ? (
            <BinChart
              bins={chartData.bins}
              maxLiquidity={chartData.maxLiquidity}
              activeBinId={pool.activeBinId}
              liveActiveBinId={liveActiveBinId}
              isLive={isLive}
              tokenXSymbol={tokenMetaX.symbol}
              tokenYSymbol={tokenMetaY.symbol}
            />
          ) : (
            <div className="flex items-center justify-center h-64 text-m-text-tertiary">
              No bin data available
            </div>
          )}
        </Card>
      </div>

      {/* Swap + Stats — symmetric 2-column grid */}
      <div
        className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-slide-up"
        style={{ animationDelay: '300ms', animationFillMode: 'both' }}
      >
        <div>
          {poolKey && (
            <SwapPanel
              pool={pool}
              poolAddress={poolKey}
              binArray={binArray}
              onSwapComplete={handleSwapComplete}
            />
          )}
        </div>
        <div>
          <StatsCards pool={pool} poolAddress={poolKey!} activeBinPrice={activeBinPrice} onRefresh={refreshPool} />
        </div>
      </div>

      {/* Remove Liquidity Modal — rendered as portal-style overlay */}
      {removingPosition && poolKey && (
        <RemoveLiquidityForm
          pool={pool!}
          poolAddress={poolKey}
          position={removingPosition.position}
          positionAddress={removingPosition.address}
          onSuccess={() => {
            setRemovingPosition(null);
            refreshPositions();
          }}
          onCancel={() => setRemovingPosition(null)}
        />
      )}
    </div>
  );
}
