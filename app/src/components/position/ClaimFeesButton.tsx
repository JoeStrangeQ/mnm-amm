'use client';

import { useState } from 'react';
import { PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import type { Position } from '@sdk/types';
import { binIdToBinArrayIndex } from '@sdk/pda';
import { useVelocity } from '@/hooks/useVelocity';
import { useTokenAccounts } from '@/hooks/useTokenAccounts';
import { Button } from '@/components/ui/Button';

interface ClaimFeesButtonProps {
  pool: PublicKey;
  position: Position;
  mintX: PublicKey;
  mintY: PublicKey;
  onSuccess: () => void;
}

export function ClaimFeesButton({
  pool,
  position,
  mintX,
  mintY,
  onSuccess,
}: ClaimFeesButtonProps) {
  const client = useVelocity();
  const { tokenAccountX, tokenAccountY } = useTokenAccounts(mintX, mintY);
  const [loading, setLoading] = useState(false);

  const hasFees =
    !position.feesOwedX.isZero() || !position.feesOwedY.isZero();

  const handleClaim = async () => {
    if (!tokenAccountX || !tokenAccountY) return;
    setLoading(true);
    try {
      const binArrayIndex = binIdToBinArrayIndex(position.lowerBinId);
      await client.claimFees(
        pool,
        binArrayIndex,
        position.lowerBinId,
        tokenAccountX,
        tokenAccountY
      );
      onSuccess();
    } catch (err: any) {
      console.error('Claim fees failed:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      variant="secondary"
      size="sm"
      loading={loading}
      disabled={!hasFees || !tokenAccountX || !tokenAccountY}
      onClick={handleClaim}
    >
      Claim Fees
    </Button>
  );
}
