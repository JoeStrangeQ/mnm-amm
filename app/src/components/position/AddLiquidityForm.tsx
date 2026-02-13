'use client';

import { useState, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import type { PoolState, LiquidityParam } from '@sdk/types';
import { binIdToBinArrayIndex } from '@sdk/pda';
import { useMnm } from '@/hooks/useMnm';
import { useTokenAccounts } from '@/hooks/useTokenAccounts';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { formatBN } from '@/lib/format';

type DistributionType = 'uniform' | 'bell-curve' | 'concentrated';

interface AddLiquidityFormProps {
  pool: PoolState;
  poolAddress: PublicKey;
  onSuccess: () => void;
}

export function AddLiquidityForm({
  pool,
  poolAddress,
  onSuccess,
}: AddLiquidityFormProps) {
  const client = useMnm();
  const { balanceX, balanceY, tokenAccountX, tokenAccountY } =
    useTokenAccounts(pool.tokenMintX, pool.tokenMintY);

  const [lowerBin, setLowerBin] = useState(
    String(pool.activeBinId - 5)
  );
  const [upperBin, setUpperBin] = useState(
    String(pool.activeBinId + 5)
  );
  const [amountX, setAmountX] = useState('');
  const [amountY, setAmountY] = useState('');
  const [distributionType, setDistributionType] = useState<DistributionType>('bell-curve');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Calculate distribution weights for given range and type
  const calculateDistributionWeights = useCallback((
    lower: number,
    upper: number,
    center: number,
    type: DistributionType
  ): number[] => {
    const numBins = upper - lower + 1;
    const weights: number[] = [];

    for (let binId = lower; binId <= upper; binId++) {
      switch (type) {
        case 'uniform':
          weights.push(1);
          break;
        case 'bell-curve': {
          const sigma = numBins / 4;
          const weight = Math.exp(-((binId - center) ** 2) / (2 * sigma ** 2));
          weights.push(weight);
          break;
        }
        case 'concentrated': {
          // Triangular distribution peaked at center
          const distance = Math.abs(binId - center);
          const maxDistance = Math.max(center - lower, upper - center);
          const weight = maxDistance > 0 ? Math.max(0, 1 - distance / maxDistance) : 1;
          weights.push(weight);
          break;
        }
      }
    }

    // Normalize weights to sum to 1
    const total = weights.reduce((sum, w) => sum + w, 0);
    return weights.map(w => w / total);
  }, []);

  const handleSubmit = useCallback(async () => {
    if (!tokenAccountX || !tokenAccountY) return;

    const lower = parseInt(lowerBin);
    const upper = parseInt(upperBin);

    if (isNaN(lower) || isNaN(upper) || lower > upper) {
      setError('Invalid bin range');
      return;
    }

    const numBins = upper - lower + 1;
    if (numBins > 64) {
      setError('Max 64 bins per position');
      return;
    }

    const totalX = amountX ? new BN(amountX) : new BN(0);
    const totalY = amountY ? new BN(amountY) : new BN(0);

    if (totalX.isZero() && totalY.isZero()) {
      setError('Enter at least one amount');
      return;
    }

    setLoading(true);
    setError('');
    setSuccess('');

    try {
      // Calculate distribution weights
      const weights = calculateDistributionWeights(lower, upper, pool.activeBinId, distributionType);
      
      const liquidityParams: LiquidityParam[] = [];
      for (let i = 0; i < numBins; i++) {
        const binId = lower + i;
        const weight = weights[i];
        const binAmountX = totalX.mul(new BN(Math.floor(weight * 1000000))).div(new BN(1000000));
        const binAmountY = totalY.mul(new BN(Math.floor(weight * 1000000))).div(new BN(1000000));
        
        liquidityParams.push({
          binId,
          amountX: binAmountX,
          amountY: binAmountY,
        });
      }

      const binArrayIndex = binIdToBinArrayIndex(lower);

      await client.addLiquidity(
        poolAddress,
        binArrayIndex,
        liquidityParams,
        lower,
        tokenAccountX,
        tokenAccountY
      );

      setSuccess('Liquidity added successfully');
      setAmountX('');
      setAmountY('');
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Failed to add liquidity');
    } finally {
      setLoading(false);
    }
  }, [
    client,
    poolAddress,
    lowerBin,
    upperBin,
    amountX,
    amountY,
    distributionType,
    calculateDistributionWeights,
    pool.activeBinId,
    tokenAccountX,
    tokenAccountY,
    onSuccess,
  ]);

  return (
    <Card>
      <h3 className="text-lg font-semibold mb-6">Add Liquidity</h3>

      {/* ── Bin Range Section ──────────────────── */}
      <div className="pb-5 mb-5 border-b border-white/[0.06]">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-3 flex items-center gap-2">
          <span className="w-1 h-4 bg-m-accent rounded-full" />
          Bin Range
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Input label="Lower Bin ID" type="number" value={lowerBin} onChange={(e) => setLowerBin(e.target.value)} />
          <Input label="Upper Bin ID" type="number" value={upperBin} onChange={(e) => setUpperBin(e.target.value)} />
        </div>
        <div className="flex items-center gap-3 mt-3">
          <span className="text-xs text-m-text-tertiary">Active bin: {pool.activeBinId}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setLowerBin(String(pool.activeBinId - 5));
              setUpperBin(String(pool.activeBinId + 5));
            }}
          >
            Center on active
          </Button>
        </div>
        {(() => {
          const numBins = parseInt(upperBin) - parseInt(lowerBin) + 1;
          if (!isNaN(numBins) && numBins > 32 && numBins <= 64) {
            return (
              <p className="text-xs text-m-accent-warn mt-2">
                Wide range ({numBins} bins) — consider narrower for better capital efficiency
              </p>
            );
          }
          return null;
        })()}
      </div>

      {/* ── Token Amounts Section ──────────────── */}
      <div className="pb-5 mb-5 border-b border-white/[0.06]">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-3 flex items-center gap-2">
          <span className="w-1 h-4 bg-m-accent rounded-full" />
          Token Amounts
        </div>
        <div className="space-y-4">
          <div>
            <Input label="Amount X (token X)" type="text" placeholder="0"
              value={amountX} onChange={(e) => setAmountX(e.target.value.replace(/[^0-9]/g, ''))} />
            {balanceX && (
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-xs text-m-text-tertiary">
                  Balance: {formatBN(balanceX)}
                </span>
                <button
                  className="rounded-full px-3 py-0.5 bg-white/[0.04] hover:bg-m-accent/10 text-m-accent text-xs font-medium transition-all duration-snap"
                  onClick={() => setAmountX(balanceX.toString())}
                >
                  MAX
                </button>
              </div>
            )}
          </div>
          <div>
            <Input label="Amount Y (token Y)" type="text" placeholder="0"
              value={amountY} onChange={(e) => setAmountY(e.target.value.replace(/[^0-9]/g, ''))} />
            {balanceY && (
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-xs text-m-text-tertiary">
                  Balance: {formatBN(balanceY)}
                </span>
                <button
                  className="rounded-full px-3 py-0.5 bg-white/[0.04] hover:bg-m-accent/10 text-m-accent text-xs font-medium transition-all duration-snap"
                  onClick={() => setAmountY(balanceY.toString())}
                >
                  MAX
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <Button variant="primary" size="lg" className="w-full" loading={loading}
        disabled={!tokenAccountX || !tokenAccountY} onClick={handleSubmit}>
        Add Liquidity
      </Button>

      {error && (
        <div className="mt-3 px-3 py-2 rounded-lg border border-m-accent-danger/30 bg-m-accent-danger/5">
          <p className="text-sm text-m-accent-danger">{error}</p>
        </div>
      )}
      {success && (
        <div className="mt-3 px-3 py-2 rounded-lg border border-m-accent-hot/30 bg-m-accent-hot/5">
          <p className="text-sm text-m-accent-hot">{success}</p>
        </div>
      )}
    </Card>
  );
}
