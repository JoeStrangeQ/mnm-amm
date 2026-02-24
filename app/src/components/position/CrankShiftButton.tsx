'use client';

import { useState, useCallback } from 'react';
import { PublicKey, Transaction, ComputeBudgetProgram } from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import type { PoolState, Position } from '@sdk/types';
import { binIdToBinArrayIndex, getBinArrayAddress, getTickMapAddress, getVaultAddress } from '@sdk/pda';
import { useMnm } from '@/hooks/useMnm';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PRIORITY_FEE_MICROLAMPORTS } from '@/lib/constants';

const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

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

      // Position's bins are all in one bin array (1-bin clamped shift)
      const arrayIndex = binIdToBinArrayIndex(position.centerBinId);
      const [binArray] = getBinArrayAddress(poolAddress, arrayIndex, programId);
      const [tickMap] = getTickMapAddress(poolAddress, programId);
      const [tokenVaultY] = getVaultAddress(poolAddress, false, programId);

      // Cranker's token Y ATA for receiving reward
      const crankerTokenY = getAssociatedTokenAddressSync(pool.tokenMintY, cranker);

      const tx = new Transaction();
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }));
      tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_FEE_MICROLAMPORTS }));

      tx.add(
        await client.program.methods
          .crankShift()
          .accounts({
            pool: poolAddress,
            position: positionAddress,
            binArray,
            tickMap,
            tokenMintY: pool.tokenMintY,
            tokenVaultY,
            crankerTokenY,
            tokenProgramY: pool.tokenProgramY ?? TOKEN_PROGRAM_ID,
            cranker,
          })
          .instruction()
      );

      await client.provider.sendAndConfirm(tx);

      await new Promise((r) => setTimeout(r, 2000));
      onSuccess();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to crank shift';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [client, pool, poolAddress, position, positionAddress, onSuccess]);

  // Only show when there's drift and position has distribution weights
  const hasWeights = position.distributionWeights?.some((w: number) => w > 0);
  if (!hasWeights || drift === 0) return null;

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
          ⚡ Crank Shift
        </Button>
      </div>
      {error && (
        <p className="text-[11px] text-m-accent-danger">{error}</p>
      )}
    </div>
  );
}
