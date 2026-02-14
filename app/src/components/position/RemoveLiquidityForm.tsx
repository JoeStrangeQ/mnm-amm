'use client';

import { useState, useCallback, useMemo } from 'react';
import { PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import type { PoolState, Position } from '@sdk/types';
import { binIdToBinArrayIndex } from '@sdk/pda';
import { useMnm } from '@/hooks/useMnm';
import { useTokenAccounts } from '@/hooks/useTokenAccounts';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';

interface RemoveLiquidityFormProps {
  pool: PoolState;
  poolAddress: PublicKey;
  position: Position;
  positionAddress: PublicKey;
  onSuccess: () => void;
  onCancel: () => void;
}

const PERCENT_OPTIONS = [25, 50, 75, 100];

export function RemoveLiquidityForm({
  pool,
  poolAddress,
  position,
  positionAddress,
  onSuccess,
  onCancel,
}: RemoveLiquidityFormProps) {
  const client = useMnm();
  const { tokenAccountX, tokenAccountY } = useTokenAccounts(
    pool.tokenMintX,
    pool.tokenMintY
  );
  const [percent, setPercent] = useState(100);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const activeBins = useMemo(() => {
    const bins: { binId: number; shares: BN }[] = [];
    for (
      let i = 0;
      i < position.liquidityShares.length;
      i++
    ) {
      const shares = position.liquidityShares[i];
      if (shares && !shares.isZero()) {
        bins.push({
          binId: position.lowerBinId + i,
          shares,
        });
      }
    }
    return bins;
  }, [position]);

  const handleRemove = useCallback(async () => {
    if (!tokenAccountX || !tokenAccountY || activeBins.length === 0) return;

    setLoading(true);
    setError('');

    try {
      const binIds = activeBins.map((b) => b.binId);
      const amounts = activeBins.map((b) =>
        b.shares.mul(new BN(percent)).div(new BN(100))
      );

      const binArrayIndex = binIdToBinArrayIndex(position.lowerBinId);

      await client.removeLiquidity(
        poolAddress,
        binArrayIndex,
        position.lowerBinId,
        binIds,
        amounts,
        tokenAccountX,
        tokenAccountY,
        pool.tokenMintX,
        pool.tokenMintY
      );

      if (percent === 100) {
        try {
          await client.closePosition(poolAddress, position.lowerBinId);
        } catch {
          // Position may not be fully empty; non-critical
        }
      }

      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Failed to remove liquidity');
    } finally {
      setLoading(false);
    }
  }, [
    client,
    poolAddress,
    position,
    activeBins,
    percent,
    tokenAccountX,
    tokenAccountY,
    onSuccess,
  ]);

  return (
    <Card>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold">Remove Liquidity</h3>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>

      <p className="text-sm text-m-text-secondary mb-4">
        Position: bins {position.lowerBinId} — {position.upperBinId} ({activeBins.length}{' '}
        active bins)
      </p>

      {/* Segmented percentage control */}
      <div className="flex rounded-full bg-white/[0.04] border border-white/[0.06] p-1 mb-6">
        {PERCENT_OPTIONS.map((p) => (
          <button
            key={p}
            onClick={() => setPercent(p)}
            className={`flex-1 py-2 rounded-full text-sm font-medium transition-all duration-200 ease-snap
              ${
                percent === p
                  ? 'btn-cta shadow-sm'
                  : 'text-m-text-secondary hover:text-m-text-primary hover:bg-white/[0.04]'
              }`}
          >
            {p}%
          </button>
        ))}
      </div>

      <Button variant="primary" size="lg" className="w-full" loading={loading}
        disabled={activeBins.length === 0 || !tokenAccountX || !tokenAccountY}
        onClick={handleRemove}>
        {percent === 100 ? 'Remove All & Close' : `Remove ${percent}%`}
      </Button>

      {error && (
        <div className="mt-3 px-3 py-2 rounded-lg border border-m-accent-danger/30 bg-m-accent-danger/5">
          <p className="text-sm text-m-accent-danger">{error}</p>
        </div>
      )}
    </Card>
  );
}
