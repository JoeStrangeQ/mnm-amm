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
        <p className="text-white/50">{poolError || 'Invalid pool address'}</p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Back link */}
      <Link
        href={`/pool/${address}`}
        className="text-sm text-white/40 hover:text-white transition-colors"
      >
        &larr; Back to Pool
      </Link>

      <h1 className="text-2xl font-bold">Position Management</h1>

      {/* Bin chart */}
      {chartData && (
        <Card>
          <BinChart
            bins={chartData.bins}
            maxLiquidity={chartData.maxLiquidity}
            activeBinId={pool.activeBinId}
          />
        </Card>
      )}

      {/* Positions */}
      <div>
        <h2 className="text-lg font-semibold mb-4">Your Positions</h2>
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

      {/* Add liquidity */}
      <AddLiquidityForm
        pool={pool}
        poolAddress={poolKey}
        onSuccess={refreshPositions}
      />
    </div>
  );
}
