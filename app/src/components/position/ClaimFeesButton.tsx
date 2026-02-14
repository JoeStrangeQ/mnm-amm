'use client';

import { useState } from 'react';
import { PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import type { Position } from '@sdk/types';
import { binIdToBinArrayIndex } from '@sdk/pda';
import { useMnm } from '@/hooks/useMnm';
import { useTokenAccounts } from '@/hooks/useTokenAccounts';
import { Button } from '@/components/ui/Button';

interface ClaimFeesButtonProps {
  pool: PublicKey;
  position: Position;
  mintX: PublicKey;
  mintY: PublicKey;
  onSuccess: () => void;
  onError?: (error: string) => void;
}

export function ClaimFeesButton({
  pool,
  position,
  mintX,
  mintY,
  onSuccess,
  onError,
}: ClaimFeesButtonProps) {
  const client = useMnm();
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
        tokenAccountY,
        mintX,
        mintY
      );
      onSuccess();
    } catch (err: any) {
      console.error('Claim fees failed:', err);
      onError?.(err.message || 'Failed to claim fees');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      variant={hasFees ? 'primary' : 'secondary'}
      size="sm"
      loading={loading}
      disabled={!hasFees || !tokenAccountX || !tokenAccountY}
      onClick={handleClaim}
      icon={hasFees ? (
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <path d="M7 1v12M4 4l3-3 3 3M4 10l3 3 3-3"/>
        </svg>
      ) : undefined}
    >
      {hasFees ? 'Claim Fees' : 'No Fees'}
    </Button>
  );
}
