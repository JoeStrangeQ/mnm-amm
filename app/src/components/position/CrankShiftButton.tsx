'use client';

import { useState, useCallback } from 'react';
import { PublicKey, Transaction, ComputeBudgetProgram } from '@solana/web3.js';
import type { PoolState, Position } from '@sdk/types';
import { binIdToBinArrayIndex, getBinArrayAddress, getTickMapAddress } from '@sdk/pda';
import { useMnm } from '@/hooks/useMnm';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PRIORITY_FEE_MICROLAMPORTS } from '@/lib/constants';

interface CrankShiftButtonProps {
  pool: PoolState;
  poolAddress: PublicKey;
  position: Position;
  positionAddress: PublicKey;
  onSuccess: () => void;
}

export function CrankShiftButton({
  pool,
  poolAddress,
  position,
  positionAddress,
  onSuccess,
}: CrankShiftButtonProps) {
  const client = useMnm();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const drift = pool.activeBinId - position.centerBinId;

  const handleCrankShift = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const programId = client.programId;
      const cranker = client.provider.wallet.publicKey;

      // Source bin array: where liquidity currently is (based on centerBinId)
      const srcIndex = binIdToBinArrayIndex(position.centerBinId);
      const [binArraySrc] = getBinArrayAddress(poolAddress, srcIndex, programId);

      // Destination bin array: where liquidity needs to move (based on activeBinId)
      const dstIndex = binIdToBinArrayIndex(pool.activeBinId);
      const [binArrayDst] = getBinArrayAddress(poolAddress, dstIndex, programId);

      const [tickMap] = getTickMapAddress(poolAddress, programId);

      const tx = new Transaction();
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }));
      tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_FEE_MICROLAMPORTS }));

      tx.add(
        await client.program.methods
          .crankShift()
          .accounts({
            pool: poolAddress,
            position: positionAddress,
            binArraySrc,
            binArrayDst,
            tickMap,
            cranker,
          })
          .instruction()
      );

      await client.provider.sendAndConfirm(tx);

      // Refresh after confirmation
      await new Promise((r) => setTimeout(r, 2000));
      onSuccess();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to crank shift';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [client, pool, poolAddress, position, positionAddress, onSuccess]);

  // Only show when shift mode is active and there's drift
  if (position.shiftMode === 0 || drift === 0) return null;

  const absDrift = Math.abs(drift);
  const driftVariant = absDrift <= 2 ? 'success' : absDrift <= 5 ? 'warning' : 'error';
  const driftSign = drift > 0 ? '+' : '';

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Badge variant={driftVariant} size="sm">
          Drift: {driftSign}{drift} bins
        </Badge>
        <Button
          variant="secondary"
          size="sm"
          loading={loading}
          onClick={handleCrankShift}
        >
          Shift Now
        </Button>
      </div>
      {error && (
        <p className="text-[11px] text-m-accent-danger">{error}</p>
      )}
    </div>
  );
}
