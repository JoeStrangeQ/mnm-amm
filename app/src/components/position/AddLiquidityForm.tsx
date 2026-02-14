'use client';

import { useState, useCallback } from 'react';
import { PublicKey, Transaction, SystemProgram } from '@solana/web3.js';
import BN from 'bn.js';
import type { PoolState, LiquidityParam } from '@sdk/types';
import {
  binIdToBinArrayIndex,
  getPositionAddress,
  getTickMapAddress,
  getBinArrayAddress,
  getVaultAddress,
} from '@sdk/pda';
import { useMnm } from '@/hooks/useMnm';
import { useTokenAccounts } from '@/hooks/useTokenAccounts';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { formatBN, getTokenSymbol } from '@/lib/format';

const TOKEN_PROGRAM_ID = new PublicKey(
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
);

type DistributionType = 'uniform' | 'bell-curve' | 'concentrated';

const DISTRIBUTION_OPTIONS: { value: DistributionType; label: string; desc: string }[] = [
  { value: 'bell-curve', label: 'Bell Curve', desc: 'Gaussian — concentrated at center' },
  { value: 'uniform', label: 'Uniform', desc: 'Equal across all bins' },
  { value: 'concentrated', label: 'Concentrated', desc: 'Triangular — peaked at active bin' },
];

function computeWeights(lower: number, upper: number, center: number, type: DistributionType): number[] {
  const numBins = upper - lower + 1;
  const weights: number[] = [];
  for (let binId = lower; binId <= upper; binId++) {
    switch (type) {
      case 'uniform':
        weights.push(1);
        break;
      case 'bell-curve': {
        const sigma = Math.max(numBins / 4, 1);
        weights.push(Math.exp(-((binId - center) ** 2) / (2 * sigma ** 2)));
        break;
      }
      case 'concentrated': {
        const dist = Math.abs(binId - center);
        const maxDist = Math.max(center - lower, upper - center, 1);
        weights.push(Math.max(0, 1 - dist / maxDist));
        break;
      }
    }
  }
  const total = weights.reduce((s, w) => s + w, 0);
  return total > 0 ? weights.map(w => w / total) : weights.map(() => 1 / numBins);
}

function DistributionPreview({ type, bins }: { type: DistributionType; bins: number }) {
  const n = Math.min(bins, 20);
  const weights = computeWeights(0, n - 1, Math.floor(n / 2), type);
  const max = Math.max(...weights, 0.001);
  return (
    <svg viewBox={`0 0 ${n * 6} 24`} className="w-full h-6 opacity-60">
      {weights.map((w, i) => (
        <rect
          key={i}
          x={i * 6 + 1}
          y={24 - (w / max) * 20}
          width={4}
          height={(w / max) * 20}
          rx={1}
          fill="var(--m-accent)"
        />
      ))}
    </svg>
  );
}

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
  const [distributionType, setDistributionType] = useState<DistributionType>('bell-curve');
  const [amountX, setAmountX] = useState('');
  const [amountY, setAmountY] = useState('');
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
      const weights = computeWeights(lower, upper, pool.activeBinId, distributionType);

      const liquidityParams: LiquidityParam[] = [];
      for (let i = 0; i < numBins; i++) {
        const binId = lower + i;
        const w = weights[i];
        // Scale weight to integer via 1e6 precision
        const wScaled = Math.floor(w * 1_000_000);
        liquidityParams.push({
          binId,
          amountX: totalX.mul(new BN(wScaled)).div(new BN(1_000_000)),
          amountY: totalY.mul(new BN(wScaled)).div(new BN(1_000_000)),
        });
      }

      const binArrayIndex = binIdToBinArrayIndex(lower);
      const owner = client.provider.wallet.publicKey;
      const programId = client.programId;

      const [positionKey] = getPositionAddress(poolAddress, owner, lower, programId);
      const [tickMap] = getTickMapAddress(poolAddress, programId);
      const [binArray] = getBinArrayAddress(poolAddress, binArrayIndex, programId);
      const [tokenVaultX] = getVaultAddress(poolAddress, true, programId);
      const [tokenVaultY] = getVaultAddress(poolAddress, false, programId);

      // Build a single transaction with all instructions
      const tx = new Transaction();

      // Add initializePosition ix if the account doesn't exist yet
      const positionAccount = await client.provider.connection.getAccountInfo(positionKey);
      if (!positionAccount) {
        const initIx = await client.program.methods
          .initializePosition(lower)
          .accounts({
            pool: poolAddress,
            position: positionKey,
            owner,
            systemProgram: SystemProgram.programId,
          })
          .instruction();
        tx.add(initIx);
      }

      // Batch addLiquidity instructions (10 bins per ix, on-chain limit)
      const BATCH_SIZE = 10;
      for (let i = 0; i < liquidityParams.length; i += BATCH_SIZE) {
        const batch = liquidityParams.slice(i, i + BATCH_SIZE);
        const params = batch.map((p) => ({
          binId: p.binId,
          amountX: p.amountX,
          amountY: p.amountY,
        }));

        const addIx = await client.program.methods
          .addLiquidity(params)
          .accounts({
            pool: poolAddress,
            tickMap,
            binArray,
            position: positionKey,
            tokenMintX: pool.tokenMintX,
            tokenMintY: pool.tokenMintY,
            tokenVaultX,
            tokenVaultY,
            userTokenX: tokenAccountX,
            userTokenY: tokenAccountY,
            owner,
            tokenProgramX: TOKEN_PROGRAM_ID,
            tokenProgramY: TOKEN_PROGRAM_ID,
          })
          .instruction();
        tx.add(addIx);
      }

      // Send as a single transaction — one wallet signature
      const sig = await client.provider.sendAndConfirm(tx);
      console.log('Add liquidity tx:', sig);

      setSuccess('Liquidity added successfully');
      setAmountX('');
      setAmountY('');
      // Wait for RPC to index the new position before refreshing
      await new Promise((r) => setTimeout(r, 2000));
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

      {/* ── Distribution Type ─────────────────── */}
      <div className="pb-5 mb-5 border-b border-white/[0.06]">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-3 flex items-center gap-2">
          <span className="w-1 h-4 bg-m-accent rounded-full" />
          Distribution
        </div>
        <div className="grid grid-cols-3 gap-2">
          {DISTRIBUTION_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => setDistributionType(opt.value)}
              className={`rounded-lg px-3 py-2 text-left transition-all duration-150 border ${
                distributionType === opt.value
                  ? 'border-m-accent/40 bg-m-accent/10 text-m-text-primary'
                  : 'border-white/[0.06] bg-white/[0.02] text-m-text-secondary hover:border-white/[0.12]'
              }`}
            >
              <div className="text-xs font-medium">{opt.label}</div>
              <div className="text-[10px] text-m-text-tertiary mt-0.5">{opt.desc}</div>
            </button>
          ))}
        </div>
        <div className="mt-3">
          <DistributionPreview
            type={distributionType}
            bins={Math.max(1, (parseInt(upperBin) || 0) - (parseInt(lowerBin) || 0) + 1)}
          />
        </div>
      </div>

      {/* ── Token Amounts Section ──────────────── */}
      <div className="pb-5 mb-5 border-b border-white/[0.06]">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-3 flex items-center gap-2">
          <span className="w-1 h-4 bg-m-accent rounded-full" />
          Token Amounts
        </div>
        <div className="space-y-4">
          <div>
            <Input label={`Amount ${getTokenSymbol(pool.tokenMintX.toBase58(), 'Token X')}`} type="text" placeholder="0"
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
            <Input label={`Amount ${getTokenSymbol(pool.tokenMintY.toBase58(), 'Token Y')}`} type="text" placeholder="0"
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
