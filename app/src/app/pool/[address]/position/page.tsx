'use client';

import { useMemo, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { PublicKey } from '@solana/web3.js';
import { binIdToBinArrayIndex } from '@sdk/pda';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import type { Position } from '@sdk/types';
import { usePool } from '@/hooks/usePool';
import { useBinArray } from '@/hooks/useBinArray';
import { usePositions } from '@/hooks/usePositions';
import { binArrayToChartData } from '@/lib/bin-utils';
import { Card } from '@/components/ui/Card';
import { Spinner } from '@/components/ui/Spinner';
import { BinChart } from '@/components/pool/BinChart';
import { PositionList } from '@/components/position/PositionList';
import { AddLiquidityForm } from '@/components/position/AddLiquidityForm';
import { RemoveLiquidityForm } from '@/components/position/RemoveLiquidityForm';
import { formatAddress } from '@/lib/format';

export default function PositionPage() {
  const params = useParams();
  const address = params.address as string;

  const poolKey = useMemo(() => {
    try {
      return new PublicKey(address);
    } catch {
      return null;
    }
  }, [address]);

  const { pool, loading: poolLoading, error: poolError } = usePool(address);

  const binArrayIndex = useMemo(() => {
    if (!pool) return null;
    return binIdToBinArrayIndex(pool.activeBinId);
  }, [pool]);

  const { binArray } = useBinArray(poolKey, binArrayIndex);
  const {
    positions,
    loading: posLoading,
    refresh: refreshPositions,
  } = usePositions(poolKey);

  const chartData = useMemo(() => {
    if (!binArray || !pool) return null;
    return binArrayToChartData(binArray, pool.binStep, pool.activeBinId);
  }, [binArray, pool]);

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

  if (poolLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Spinner size="lg" />
      </div>
    );
  }

  if (poolError || !pool || !poolKey) {
    return (
      <Card className="max-w-lg mx-auto mt-20 text-center">
        <h2 className="text-xl font-semibold mb-2">Pool Not Found</h2>
        <p className="text-m-text-secondary">{poolError || 'Invalid pool address'}</p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {/* Page header */}
      <div className="flex items-center gap-4">
        <Link
          href={`/pool/${address}`}
          className="p-2 rounded-lg text-m-text-tertiary hover:text-m-text-primary hover:bg-m-surface-raised transition-all duration-snap"
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 10H5M5 10l4-4M5 10l4 4"/>
          </svg>
        </Link>
        <div>
          <h1 className="text-2xl font-heading font-bold text-m-text-primary">Position Management</h1>
          <p className="text-sm text-m-text-tertiary font-mono">{formatAddress(address)}</p>
        </div>
      </div>

      {/* ── Liquidity Distribution ──────────────── */}
      {chartData && (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <span className="w-0.5 h-5 bg-m-accent rounded-full" />
            <h2 className="text-base font-heading font-semibold text-m-text-primary">Liquidity Distribution</h2>
          </div>
          <Card>
            <BinChart
              bins={chartData.bins}
              maxLiquidity={chartData.maxLiquidity}
              activeBinId={pool.activeBinId}
            />
          </Card>
        </div>
      )}

      {/* ── Your Positions ─────────────────────── */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <span className="w-0.5 h-5 bg-m-accent rounded-full" />
          <h2 className="text-base font-heading font-semibold text-m-text-primary flex items-center gap-2">
            Your Positions
            {positions.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-m-accent/10 text-m-accent text-xs font-mono">
                {positions.length}
              </span>
            )}
          </h2>
        </div>
        {posLoading ? (
          <div className="flex justify-center py-8">
            <Spinner size="md" />
          </div>
        ) : (
          <PositionList
            positions={positions}
            pool={pool}
            poolAddress={poolKey}
            onRefresh={refreshPositions}
            onRemove={handleRemove}
          />
        )}
      </div>

      {/* Remove form */}
      {removingPosition && (
        <RemoveLiquidityForm
          pool={pool}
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

      {/* ── Add Liquidity ──────────────────────── */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <span className="w-0.5 h-5 bg-m-accent rounded-full" />
          <h2 className="text-base font-heading font-semibold text-m-text-primary">Add Liquidity</h2>
        </div>
        <AddLiquidityForm
          pool={pool}
          poolAddress={poolKey}
          onSuccess={refreshPositions}
        />
      </div>
    </div>
  );
}
