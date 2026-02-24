'use client';

import { useState, useCallback } from 'react';
import { PublicKey, Transaction, ComputeBudgetProgram, SystemProgram } from '@solana/web3.js';
import { useMnm } from '@/hooks/useMnm';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PRIORITY_FEE_MICROLAMPORTS } from '@/lib/constants';
import { binIdToBinArrayIndex, getBinArrayAddress } from '@sdk/pda';

interface MigratePositionButtonProps {
  positionAddress: PublicKey;
  poolAddress: PublicKey;
  lowerBinId: number;
  accountSize: number;
  onSuccess: () => void;
}

const V1_SIZE = 3176; // 8 + 3168

export function MigratePositionButton({
  positionAddress,
  poolAddress,
  lowerBinId,
  accountSize,
  onSuccess,
}: MigratePositionButtonProps) {
  const client = useMnm();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Only show for v1 positions
  if (accountSize !== V1_SIZE) return null;

  const handleMigrate = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const binArrayIndex = binIdToBinArrayIndex(lowerBinId);
      const [binArray] = getBinArrayAddress(poolAddress, binArrayIndex, client.programId);

      const tx = new Transaction();
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }));
      tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_FEE_MICROLAMPORTS }));

      tx.add(
        await client.program.methods
          .migratePositionV2()
          .accounts({
            pool: poolAddress,
            position: positionAddress,
            binArray,
            owner: client.provider.wallet.publicKey,
            systemProgram: SystemProgram.programId,
          })
          .instruction()
      );

      await client.provider.sendAndConfirm(tx);
      await new Promise((r) => setTimeout(r, 2000));
      onSuccess();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Migration failed';
      setError(msg.slice(0, 200));
    } finally {
      setLoading(false);
    }
  }, [client, positionAddress, poolAddress, lowerBinId, onSuccess]);

  return (
    <div className="flex flex-col gap-2 p-3 rounded-lg bg-yellow-500/10 border border-yellow-500/20">
      <div className="flex items-center gap-2">
        <Badge variant="warning" size="sm">v1 Position</Badge>
        <span className="text-xs text-m-text-secondary">
          Needs migration for crank shift support
        </span>
      </div>
      <Button
        variant="primary"
        size="sm"
        loading={loading}
        onClick={handleMigrate}
      >
        Migrate to v2
      </Button>
      {error && (
        <p className="text-[11px] text-m-accent-danger">{error}</p>
      )}
    </div>
  );
}
