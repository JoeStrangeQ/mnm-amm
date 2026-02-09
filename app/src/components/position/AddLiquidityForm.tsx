'use client';

import { useState, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import type { PoolState, LiquidityParam } from '@sdk/types';
import { binIdToBinArrayIndex } from '@sdk/pda';
import { useVelocity } from '@/hooks/useVelocity';
import { useTokenAccounts } from '@/hooks/useTokenAccounts';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ShiftModeSelector } from './ShiftModeSelector';
import { formatBN } from '@/lib/format';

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
  const client = useVelocity();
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
  const [shiftMode, setShiftMode] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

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
      const perBinX = totalX.div(new BN(numBins));
      const perBinY = totalY.div(new BN(numBins));

      const liquidityParams: LiquidityParam[] = [];
      for (let binId = lower; binId <= upper; binId++) {
        liquidityParams.push({
          binId,
          amountX: perBinX,
          amountY: perBinY,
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

      if (shiftMode !== 0) {
        await client.setShiftMode(poolAddress, lower, shiftMode);
      }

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
    shiftMode,
    tokenAccountX,
    tokenAccountY,
    onSuccess,
  ]);

  return (
    <Card>
      <h3 className="text-lg font-semibold mb-4">Add Liquidity</h3>

      <div className="grid grid-cols-2 gap-3 mb-4">
        <Input
          label="Lower Bin ID"
          type="number"
          value={lowerBin}
          onChange={(e) => setLowerBin(e.target.value)}
        />
        <Input
          label="Upper Bin ID"
          type="number"
          value={upperBin}
          onChange={(e) => setUpperBin(e.target.value)}
        />
      </div>

      <div className="flex items-center gap-2 mb-4">
        <span className="text-xs text-white/40">Active bin: {pool.activeBinId}</span>
        <button
          className="text-xs text-accent hover:underline"
          onClick={() => {
            setLowerBin(String(pool.activeBinId - 5));
            setUpperBin(String(pool.activeBinId + 5));
          }}
        >
          Center on active
        </button>
      </div>

      <div className="space-y-3 mb-4">
        <div>
          <Input
            label="Amount X (token X)"
            type="text"
            placeholder="0"
            value={amountX}
            onChange={(e) => setAmountX(e.target.value.replace(/[^0-9]/g, ''))}
          />
          {balanceX && (
            <div className="flex items-center gap-2 mt-1">
              <span className="text-xs text-white/40">
                Balance: {formatBN(balanceX)}
              </span>
              <button
                className="text-xs text-accent hover:underline"
                onClick={() => setAmountX(balanceX.toString())}
              >
                MAX
              </button>
            </div>
          )}
        </div>
        <div>
          <Input
            label="Amount Y (token Y)"
            type="text"
            placeholder="0"
            value={amountY}
            onChange={(e) => setAmountY(e.target.value.replace(/[^0-9]/g, ''))}
          />
          {balanceY && (
            <div className="flex items-center gap-2 mt-1">
              <span className="text-xs text-white/40">
                Balance: {formatBN(balanceY)}
              </span>
              <button
                className="text-xs text-accent hover:underline"
                onClick={() => setAmountY(balanceY.toString())}
              >
                MAX
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mb-4">
        <label className="text-sm text-white/50 font-medium mb-2 block">
          Shift Mode
        </label>
        <ShiftModeSelector
          currentMode={shiftMode}
          onSelect={setShiftMode}
        />
      </div>

      <Button
        variant="primary"
        size="lg"
        className="w-full"
        loading={loading}
        disabled={!tokenAccountX || !tokenAccountY}
        onClick={handleSubmit}
      >
        Add Liquidity
      </Button>

      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
      {success && <p className="mt-3 text-sm text-green-400">{success}</p>}
    </Card>
  );
}
