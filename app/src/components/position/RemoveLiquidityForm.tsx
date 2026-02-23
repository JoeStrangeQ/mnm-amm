'use client';

import { useState, useCallback, useMemo, useEffect } from 'react';
import { PublicKey, Transaction, ComputeBudgetProgram, SystemProgram } from '@solana/web3.js';
import { NATIVE_MINT, createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, createCloseAccountInstruction } from '@solana/spl-token';
import BN from 'bn.js';
import type { PoolState, Position } from '@sdk/types';
import {
  binIdToBinArrayIndex,
  getTickMapAddress,
  getBinArrayAddress,
  getPositionAddress,
  getVaultAddress,
} from '@sdk/pda';
import { useMnm } from '@/hooks/useMnm';
import { useTokenAccounts } from '@/hooks/useTokenAccounts';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { TOKEN_SYMBOLS, PRIORITY_FEE_MICROLAMPORTS } from '@/lib/constants';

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

  // Lock body scroll when modal is open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  const symbolX = TOKEN_SYMBOLS[pool.tokenMintX.toBase58()] || 'Token X';
  const symbolY = TOKEN_SYMBOLS[pool.tokenMintY.toBase58()] || 'Token Y';

  const activeBins = useMemo(() => {
    const bins: { binId: number; shares: BN }[] = [];
    for (let i = 0; i < position.liquidityX.length; i++) {
      const liqX = position.liquidityX[i] || new BN(0);
      const liqY = position.liquidityY[i] || new BN(0);
      const shares = liqX.add(liqY);
      if (!shares.isZero()) {
        bins.push({
          binId: position.lowerBinId + i,
          shares,
        });
      }
    }
    return bins;
  }, [position]);

  const handleRemove = useCallback(async () => {
    if (activeBins.length === 0) return;

    setLoading(true);
    setError('');

    try {
      const owner = client.provider.wallet.publicKey;
      const programId = client.programId;

      const isNativeSolX = pool.tokenMintX.equals(NATIVE_MINT);
      const isNativeSolY = pool.tokenMintY.equals(NATIVE_MINT);

      let userTokenXAddr = tokenAccountX;
      let userTokenYAddr = tokenAccountY;

      const tx = new Transaction();
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 800_000 }));
      tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_FEE_MICROLAMPORTS }));

      if (isNativeSolX) {
        const ata = getAssociatedTokenAddressSync(NATIVE_MINT, owner);
        tx.add(createAssociatedTokenAccountIdempotentInstruction(owner, ata, owner, NATIVE_MINT));
        userTokenXAddr = ata;
      }
      if (isNativeSolY) {
        const ata = getAssociatedTokenAddressSync(NATIVE_MINT, owner);
        tx.add(createAssociatedTokenAccountIdempotentInstruction(owner, ata, owner, NATIVE_MINT));
        userTokenYAddr = ata;
      }

      if (!userTokenXAddr || !userTokenYAddr) {
        setError('Token accounts not found. Connect wallet and ensure you have token accounts.');
        setLoading(false);
        return;
      }

      const binIds = activeBins.map((b) => b.binId);
      const amounts = activeBins.map((b) =>
        b.shares.mul(new BN(percent)).div(new BN(100))
      );

      const paramsByArray = new Map<number, { binIds: number[]; amounts: BN[] }>();
      for (let i = 0; i < binIds.length; i++) {
        const arrayIndex = binIdToBinArrayIndex(binIds[i]);
        if (!paramsByArray.has(arrayIndex)) {
          paramsByArray.set(arrayIndex, { binIds: [], amounts: [] });
        }
        paramsByArray.get(arrayIndex)!.binIds.push(binIds[i]);
        paramsByArray.get(arrayIndex)!.amounts.push(amounts[i]);
      }

      const [tickMap] = getTickMapAddress(poolAddress, programId);
      const [positionKey] = getPositionAddress(poolAddress, owner, position.lowerBinId, programId);
      const [tokenVaultX] = getVaultAddress(poolAddress, true, programId);
      const [tokenVaultY] = getVaultAddress(poolAddress, false, programId);

      const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

      // Claim accrued fees before withdrawal
      const posArrayIndex = binIdToBinArrayIndex(position.lowerBinId);
      const [claimBinArray] = getBinArrayAddress(poolAddress, posArrayIndex, programId);
      try {
        const claimFeesIx = await client.program.methods
          .claimFees()
          .accounts({
            pool: poolAddress,
            position: positionKey,
            binArray: claimBinArray,
            tokenMintX: pool.tokenMintX,
            tokenMintY: pool.tokenMintY,
            tokenVaultX,
            tokenVaultY,
            userTokenX: userTokenXAddr,
            userTokenY: userTokenYAddr,
            owner,
            tokenProgramX: pool.tokenProgramX,
            tokenProgramY: pool.tokenProgramY,
          })
          .instruction();
        tx.add(claimFeesIx);
      } catch {
        // No fees to claim — non-critical
      }

      const MAX_BINS_PER_IX = 64; // On-chain MAX_BINS_PER_POSITION

      for (const [arrayIndex, params] of paramsByArray) {
        const [binArray] = getBinArrayAddress(poolAddress, arrayIndex, programId);

        // Chunk into batches of MAX_BINS_PER_IX
        for (let i = 0; i < params.binIds.length; i += MAX_BINS_PER_IX) {
          const chunkBinIds = params.binIds.slice(i, i + MAX_BINS_PER_IX);
          const chunkAmounts = params.amounts.slice(i, i + MAX_BINS_PER_IX);

          const removeIx = await client.program.methods
            .removeLiquidity(chunkBinIds, chunkAmounts)
            .accounts({
              pool: poolAddress,
              tickMap,
              binArray,
              position: positionKey,
              tokenMintX: pool.tokenMintX,
              tokenMintY: pool.tokenMintY,
              tokenVaultX,
              tokenVaultY,
              userTokenX: userTokenXAddr,
              userTokenY: userTokenYAddr,
              owner,
              tokenProgramX: pool.tokenProgramX,
              tokenProgramY: pool.tokenProgramY,
            })
            .instruction();
          tx.add(removeIx);
        }
      }

      if (percent === 100) {
        try {
          const closeIx = await client.program.methods
            .closePosition()
            .accounts({
              pool: poolAddress,
              position: positionKey,
              owner,
              systemProgram: SystemProgram.programId,
            })
            .instruction();
          tx.add(closeIx);
        } catch {
          // non-critical
        }
      }

      if (isNativeSolX || isNativeSolY) {
        const ata = getAssociatedTokenAddressSync(NATIVE_MINT, owner);
        tx.add(createCloseAccountInstruction(ata, owner, owner));
      }

      await client.provider.sendAndConfirm(tx);
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Failed to remove liquidity');
    } finally {
      setLoading(false);
    }
  }, [
    client,
    poolAddress,
    pool,
    position,
    activeBins,
    percent,
    tokenAccountX,
    tokenAccountY,
    onSuccess,
  ]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-m-void/80 backdrop-blur-sm"
        onClick={loading ? undefined : onCancel}
      />

      {/* Modal */}
      <div className="relative w-full max-w-md glass-modal rounded-2xl animate-slide-up">
        {/* Close button */}
        <button
          onClick={loading ? undefined : onCancel}
          disabled={loading}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/[0.05] border border-white/[0.08] flex items-center justify-center text-m-text-tertiary hover:text-m-text-primary hover:bg-white/[0.1] transition-all duration-200 z-10 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        <div className="p-6">
          {/* Header */}
          <div className="text-center mb-6">
            <div className="w-12 h-12 mx-auto rounded-full bg-m-accent-danger/15 flex items-center justify-center mb-3">
              <svg className="w-6 h-6 text-m-accent-danger" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 7.5L7.5 3m0 0L12 7.5M7.5 3v13.5m13.5-6L16.5 15m0 0L12 10.5M16.5 15V1.5" />
              </svg>
            </div>
            <h2 className="text-xl font-heading font-bold text-m-text-primary">
              Remove Liquidity
            </h2>
            <p className="text-sm text-m-text-secondary mt-1">
              {symbolX} / {symbolY}
            </p>
          </div>

          {/* Position info */}
          <div className="grid grid-cols-2 gap-3 mb-6">
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-4 py-3 text-center">
              <p className="text-[10px] text-m-text-tertiary uppercase tracking-wider mb-1">Bin Range</p>
              <p className="text-sm font-mono text-m-text-primary">
                {position.lowerBinId} — {position.upperBinId}
              </p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-4 py-3 text-center">
              <p className="text-[10px] text-m-text-tertiary uppercase tracking-wider mb-1">Active Bins</p>
              <p className="text-sm font-mono text-m-text-primary">
                {activeBins.length}
              </p>
            </div>
          </div>

          {/* Percentage selector */}
          <div className="mb-6">
            <label className="block text-xs text-m-text-tertiary uppercase tracking-wider mb-2 text-center">
              Amount to Remove
            </label>
            <div className="flex rounded-full bg-white/[0.04] border border-white/[0.06] p-1">
              {PERCENT_OPTIONS.map((p) => (
                <button
                  key={p}
                  onClick={() => setPercent(p)}
                  disabled={loading}
                  className={`flex-1 py-2.5 rounded-full text-sm font-medium transition-all duration-200 ease-snap cursor-pointer disabled:cursor-not-allowed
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
          </div>

          {/* Error message */}
          {error && (
            <div className="mb-4 px-4 py-3 rounded-xl border border-m-accent-danger/30 bg-m-accent-danger/5">
              <p className="text-sm text-m-accent-danger break-all">{error}</p>
            </div>
          )}

          {/* Loading state */}
          {loading && (
            <div className="flex items-center justify-center gap-3 mb-4 rounded-xl bg-m-accent/10 border border-m-accent/20 px-4 py-3">
              <Spinner size="sm" className="text-m-accent" />
              <p className="text-sm text-m-accent">Removing liquidity...</p>
            </div>
          )}

          {/* Action buttons */}
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="secondary"
              size="lg"
              onClick={onCancel}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="lg"
              loading={loading}
              disabled={activeBins.length === 0}
              onClick={handleRemove}
            >
              {percent === 100 ? 'Remove All' : `Remove ${percent}%`}
            </Button>
          </div>

          {percent === 100 && (
            <p className="text-[11px] text-m-text-tertiary text-center mt-3">
              Position will be closed after full withdrawal
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
