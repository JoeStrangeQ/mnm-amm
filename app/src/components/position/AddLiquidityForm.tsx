'use client';

import { useState, useCallback } from 'react';
import { PublicKey, Transaction, TransactionInstruction, SystemProgram, ComputeBudgetProgram, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { useWallet } from '@solana/wallet-adapter-react';
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountInstruction, NATIVE_MINT } from '@solana/spl-token';
import BN from 'bn.js';
import type { PoolState, LiquidityParam } from '@sdk/types';
import {
  binIdToBinArrayIndex,
  getPositionAddress,
  getTickMapAddress,
  getBinArrayAddress,
  getVaultAddress,
} from '@sdk/pda';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import { useMnm } from '@/hooks/useMnm';
import { useTokenAccounts } from '@/hooks/useTokenAccounts';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PRIORITY_FEE_MICROLAMPORTS, KNOWN_DECIMALS } from '@/lib/constants';

/** Max bins per addLiquidity instruction to fit within Solana's 1232-byte tx limit */
const BINS_PER_IX = 23;
import { formatBN, getTokenSymbol, formatPriceNumber, formatUsd } from '@/lib/format';
// shift-mode helpers not needed — Auto-Shift UI is self-contained

/**
 * Parse a human-readable decimal string (e.g. "1.5") into lamports BN
 * given the token's decimals (e.g. 9 → 1_500_000_000).
 */
function parseDecimalToBN(value: string, decimals: number): BN {
  if (!value || value === '.' || value === '') return new BN(0);
  // Strip commas, spaces, and other non-numeric chars (except . and -)
  const cleaned = value.replace(/[^0-9.]/g, '');
  if (!cleaned || cleaned === '.') return new BN(0);
  const parts = cleaned.split('.');
  const whole = parts[0] || '0';
  let frac = parts[1] || '';
  // Truncate fractional part to max decimals
  frac = frac.slice(0, decimals).padEnd(decimals, '0');
  const raw = whole + frac;
  // Strip leading zeros but keep at least "0"
  return new BN(raw.replace(/^0+/, '') || '0');
}

const TOKEN_PROGRAM_ID = new PublicKey(
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
);

type DistributionType = 'uniform' | 'bell-curve' | 'concentrated' | 'bid-ask';
type PositionSize = 'sniper' | 'standard' | 'wide' | 'custom';

const DISTRIBUTION_OPTIONS: { value: DistributionType; label: string; desc: string }[] = [
  { value: 'bell-curve', label: 'Bell Curve', desc: 'Gaussian — concentrated at center' },
  { value: 'uniform', label: 'Uniform', desc: 'Equal across all bins' },
  { value: 'concentrated', label: 'Concentrated', desc: 'Triangular — peaked at active bin' },
  { value: 'bid-ask', label: 'Bid-Ask', desc: 'U-shape — heavy at edges, light at center. Static only.' },
];

function PositionIcon({ type, className }: { type: PositionSize; className?: string }) {
  const props = { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, className };
  switch (type) {
    case 'sniper':
      return <svg {...props}><circle cx="8" cy="8" r="5.5" /><circle cx="8" cy="8" r="2" /><line x1="8" y1="1" x2="8" y2="4" /><line x1="8" y1="12" x2="8" y2="15" /><line x1="1" y1="8" x2="4" y2="8" /><line x1="12" y1="8" x2="15" y2="8" /></svg>;
    case 'standard':
      return <svg {...props}><line x1="3" y1="4" x2="13" y2="4" /><line x1="4.5" y1="8" x2="11.5" y2="8" /><line x1="3" y1="12" x2="13" y2="12" /></svg>;
    case 'wide':
      return <svg {...props}><polyline points="1,8 4,8" /><polyline points="12,8 15,8" /><polyline points="4,4 1,8 4,12" /><polyline points="12,4 15,8 12,12" /><line x1="6" y1="5" x2="6" y2="11" /><line x1="10" y1="5" x2="10" y2="11" /></svg>;
    case 'custom':
      return <svg {...props}><path d="M11.5 1.5l3 3-8.5 8.5H3v-3L11.5 1.5z" /><line x1="9.5" y1="3.5" x2="12.5" y2="6.5" /></svg>;
  }
}

const POSITION_SIZE_OPTIONS: { value: PositionSize; label: string; bins: number; desc: string; efficiency: string }[] = [
  { value: 'sniper', label: 'Sniper', bins: 3, desc: 'Max capital efficiency. Best with auto-shift.', efficiency: '~20x vs full range' },
  { value: 'standard', label: 'Balanced', bins: 10, desc: 'Balanced range. Good with auto-shift.', efficiency: '~6x vs full range' },
  { value: 'wide', label: 'Wide', bins: 30, desc: 'Set and forget. Works without shifting.', efficiency: '~2x vs full range' },
  { value: 'custom', label: 'Custom', bins: 0, desc: 'Set your own bin range.', efficiency: '' },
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
      case 'bid-ask': {
        // U-shaped: inverse gaussian. Heavy at edges (bid/ask), light at center.
        // Uses a quadratic curve: weight = (dist/maxDist)^2 + minWeight
        // minWeight ensures some liquidity at center (not zero).
        const dist = Math.abs(binId - center);
        const maxDist = Math.max(center - lower, upper - center, 1);
        const normalizedDist = dist / maxDist;
        const minWeight = 0.15; // 15% base at center
        weights.push(minWeight + (1 - minWeight) * (normalizedDist * normalizedDist));
        break;
      }
    }
  }
  const total = weights.reduce((s, w) => s + w, 0);
  return total > 0 ? weights.map(w => w / total) : weights.map(() => 1 / numBins);
}

/** Format a price with enough significant digits to differentiate bin prices */
function formatPrice(price: number): string {
  if (price === 0) return '0';
  if (price >= 1) return price.toFixed(2);
  // For small prices, show enough digits to be meaningful
  const digits = Math.max(2, -Math.floor(Math.log10(Math.abs(price))) + 3);
  return price.toFixed(Math.min(digits, 10));
}

function binIdToPrice(binId: number, binStep: number, decimalsX: number = 9, decimalsY: number = 6): number {
  try {
    const priceQ64 = getPriceFromBinId(binId, binStep);
    const rawPrice = priceToDecimal(priceQ64);
    // Adjust for decimal difference: human_price = raw_price × 10^(decX - decY)
    return rawPrice * Math.pow(10, decimalsX - decimalsY);
  } catch {
    return 0;
  }
}

function priceToBinId(humanPrice: number, binStep: number, decimalsX: number, decimalsY: number): number {
  const rawPrice = humanPrice * Math.pow(10, decimalsY - decimalsX);
  return Math.round(Math.log(rawPrice) / Math.log(1 + binStep / 10000));
}

// Shift mode options moved inline to Auto-Shift section

function DistributionPreview({ type, bins }: { type: DistributionType; bins: number }) {
  const n = Math.max(Math.min(bins, 40), 1);
  const barWidth = Math.max(2, Math.min(6, 120 / n));
  const gap = Math.max(0.5, barWidth * 0.25);
  const totalWidth = n * (barWidth + gap);
  const weights = computeWeights(0, n - 1, Math.floor(n / 2), type);
  const max = Math.max(...weights, 0.001);
  return (
    <svg viewBox={`0 0 ${totalWidth} 28`} className="w-full h-8 opacity-70">
      {weights.map((w, i) => {
        const h = Math.max(1, (w / max) * 24);
        return (
          <rect
            key={i}
            x={i * (barWidth + gap)}
            y={28 - h}
            width={barWidth}
            height={h}
            rx={barWidth > 3 ? 1 : 0.5}
            fill="var(--m-accent)"
          />
        );
      })}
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
  const wallet = useWallet();
  const { balanceX, balanceY, tokenAccountX, tokenAccountY, decimalsX, decimalsY, isNativeSolX, isNativeSolY } =
    useTokenAccounts(pool.tokenMintX, pool.tokenMintY);

  // Token decimals for price display (use known map as fallback when wallet not connected)
  const decX = KNOWN_DECIMALS[pool.tokenMintX.toBase58()] ?? decimalsX;
  const decY = KNOWN_DECIMALS[pool.tokenMintY.toBase58()] ?? decimalsY;

  const [positionSize, setPositionSize] = useState<PositionSize>('standard');
  const [shiftMode, setShiftMode] = useState(3);

  // Price-based range (primary inputs)
  const activePrice = binIdToPrice(pool.activeBinId, pool.binStep, decX, decY);
  const defaultLower = pool.activeBinId - 5;
  const defaultUpper = pool.activeBinId + 5;
  const [minPrice, setMinPrice] = useState(() => formatPrice(binIdToPrice(defaultLower, pool.binStep, decX, decY)));
  const [maxPrice, setMaxPrice] = useState(() => formatPrice(binIdToPrice(defaultUpper, pool.binStep, decX, decY)));

  // Derive bin IDs from prices
  const lowerBin = String(
    minPrice && !isNaN(parseFloat(minPrice)) ? priceToBinId(parseFloat(minPrice), pool.binStep, decX, decY) : defaultLower
  );
  const upperBin = String(
    maxPrice && !isNaN(parseFloat(maxPrice)) ? priceToBinId(parseFloat(maxPrice), pool.binStep, decX, decY) : defaultUpper
  );
  const [distributionType, setDistributionType] = useState<DistributionType>('bell-curve');
  const [amountX, setAmountX] = useState('');
  const [amountY, setAmountY] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handlePositionSizeChange = useCallback((size: PositionSize) => {
    setPositionSize(size);
    if (size !== 'custom') {
      const preset = POSITION_SIZE_OPTIONS.find(o => o.value === size)!;
      const half = Math.floor(preset.bins / 2);
      const lo = pool.activeBinId - half;
      const hi = pool.activeBinId + half;
      setMinPrice(formatPrice(binIdToPrice(lo, pool.binStep, decX, decY)));
      setMaxPrice(formatPrice(binIdToPrice(hi, pool.binStep, decX, decY)));
    }
    setShiftMode(size === 'wide' ? 0 : 3);
  }, [pool.activeBinId, pool.binStep, decX, decY]);

  const handleSubmit = useCallback(async () => {
    if (!wallet.publicKey) return;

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

    const totalX = amountX ? parseDecimalToBN(amountX, decimalsX) : new BN(0);
    const totalY = amountY ? parseDecimalToBN(amountY, decimalsY) : new BN(0);

    console.log('[AddLiq] decimalsX:', decimalsX, 'decimalsY:', decimalsY);
    console.log('[AddLiq] totalX:', totalX.toString(), 'totalY:', totalY.toString());
    console.log('[AddLiq] bins:', lower, '→', upper, '(', upper - lower + 1, 'bins)');
    console.log('[AddLiq] tokenProgramX:', pool.tokenProgramX?.toBase58(), 'tokenProgramY:', pool.tokenProgramY?.toBase58());

    if (totalX.isZero() && totalY.isZero()) {
      setError('Enter at least one amount');
      return;
    }

    setLoading(true);
    setError('');
    setSuccess('');

    try {
      const weights = computeWeights(lower, upper, pool.activeBinId, distributionType);

      // Separate weights for X-side (bins >= activeBin) and Y-side (bins <= activeBin)
      // so each token's total is distributed only among eligible bins.
      let sumWeightsX = 0;
      let sumWeightsY = 0;
      for (let i = 0; i < numBins; i++) {
        const binId = lower + i;
        if (binId >= pool.activeBinId) sumWeightsX += weights[i];
        if (binId <= pool.activeBinId) sumWeightsY += weights[i];
      }

      const liquidityParams: LiquidityParam[] = [];
      for (let i = 0; i < numBins; i++) {
        const binId = lower + i;
        const w = weights[i];

        // X goes to bins >= activeBinId, Y goes to bins <= activeBinId
        const wxScaled = binId >= pool.activeBinId && sumWeightsX > 0
          ? Math.floor((w / sumWeightsX) * 1_000_000)
          : 0;
        const wyScaled = binId <= pool.activeBinId && sumWeightsY > 0
          ? Math.floor((w / sumWeightsY) * 1_000_000)
          : 0;

        liquidityParams.push({
          binId,
          amountX: totalX.mul(new BN(wxScaled)).div(new BN(1_000_000)),
          amountY: totalY.mul(new BN(wyScaled)).div(new BN(1_000_000)),
        });
      }

      console.log('[AddLiq] liquidityParams:', liquidityParams.map(p => ({
        binId: p.binId, x: p.amountX.toString(), y: p.amountY.toString()
      })));

      const owner = client.provider.wallet.publicKey;
      const programId = client.programId;

      // Resolve token accounts — derive ATAs for missing sides (single-sided deposits)
      const resolvedTokenAccountX = tokenAccountX ?? getAssociatedTokenAddressSync(pool.tokenMintX, owner);
      const resolvedTokenAccountY = tokenAccountY ?? (isNativeSolY
        ? getAssociatedTokenAddressSync(NATIVE_MINT, owner)
        : getAssociatedTokenAddressSync(pool.tokenMintY, owner));

      // Track if we need to create ATAs
      const createAtaIxs: TransactionInstruction[] = [];
      if (!tokenAccountX && !isNativeSolX) {
        createAtaIxs.push(
          createAssociatedTokenAccountInstruction(owner, resolvedTokenAccountX, owner, pool.tokenMintX)
        );
      }
      if (!tokenAccountY && !isNativeSolY) {
        createAtaIxs.push(
          createAssociatedTokenAccountInstruction(owner, resolvedTokenAccountY, owner, pool.tokenMintY)
        );
      }

      // Calculate all unique BinArray indices needed for the position range
      const uniqueBinArrayIndices = new Set<number>();
      for (let binId = lower; binId <= upper; binId++) {
        uniqueBinArrayIndices.add(binIdToBinArrayIndex(binId));
      }
      const binArrayIndices = Array.from(uniqueBinArrayIndices);

      const [positionKey] = getPositionAddress(poolAddress, owner, lower, programId);
      const [tickMap] = getTickMapAddress(poolAddress, programId);
      const [tokenVaultX] = getVaultAddress(poolAddress, true, programId);
      const [tokenVaultY] = getVaultAddress(poolAddress, false, programId);

      // ── Setup: WSOL, BinArrays, Position init ──
      const needsWrap = isNativeSolX || isNativeSolY;

      // Pre-flight: initialize BinArrays and Position if needed (separate tx)
      const setupTx = new Transaction();
      setupTx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }));
      setupTx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_FEE_MICROLAMPORTS }));
      let needsSetup = false;

      for (const arrayIndex of binArrayIndices) {
        const [binArrayPDA] = getBinArrayAddress(poolAddress, arrayIndex, programId);
        const binArrayAccount = await client.provider.connection.getAccountInfo(binArrayPDA);
        if (!binArrayAccount) {
          setupTx.add(
            await client.program.methods
              .initializeBinArray(arrayIndex)
              .accounts({
                pool: poolAddress,
                binArray: binArrayPDA,
                authority: owner,
                systemProgram: SystemProgram.programId,
              })
              .instruction()
          );
          needsSetup = true;
        }
      }

      const positionAccount = await client.provider.connection.getAccountInfo(positionKey);
      if (!positionAccount) {
        setupTx.add(
          await client.program.methods
            .initializePosition(lower)
            .accounts({
              pool: poolAddress,
              position: positionKey,
              owner,
              systemProgram: SystemProgram.programId,
            })
            .instruction()
        );
        needsSetup = true;
      }

      if (needsSetup) {
        setSuccess('Initializing position... (1/2)');
        const setupSig = await client.provider.sendAndConfirm(setupTx);
        if (process.env.NODE_ENV === 'development') console.log('Setup tx:', setupSig);
        // Wait for confirmation before proceeding
        await new Promise((r) => setTimeout(r, 2000));
      }

      // ── Group liquidity params by BinArray ──
      const paramsByBinArray = new Map<number, LiquidityParam[]>();
      for (const param of liquidityParams) {
        const arrayIndex = binIdToBinArrayIndex(param.binId);
        if (!paramsByBinArray.has(arrayIndex)) {
          paramsByBinArray.set(arrayIndex, []);
        }
        paramsByBinArray.get(arrayIndex)!.push(param);
      }

      // ── Build addLiquidity instructions ──
      const addLiqIxs: TransactionInstruction[] = [];
      for (const [arrayIndex, params] of paramsByBinArray) {
        const [binArray] = getBinArrayAddress(poolAddress, arrayIndex, programId);
        // Max ~23 bins per instruction to stay under tx size limit
        for (let i = 0; i < params.length; i += BINS_PER_IX) {
          const batch = params.slice(i, i + BINS_PER_IX);
          const batchParams = batch.map((p) => ({
            binId: p.binId,
            amountX: p.amountX,
            amountY: p.amountY,
          }));

          addLiqIxs.push(
            await client.program.methods
              .addLiquidity(batchParams)
              .accounts({
                pool: poolAddress,
                tickMap,
                binArray,
                position: positionKey,
                tokenMintX: pool.tokenMintX,
                tokenMintY: pool.tokenMintY,
                tokenVaultX,
                tokenVaultY,
                userTokenX: resolvedTokenAccountX,
                userTokenY: resolvedTokenAccountY,
                owner,
                tokenProgramX: pool.tokenProgramX,
                tokenProgramY: pool.tokenProgramY,
              })
              .instruction()
          );
        }
      }

      // ── Send transactions: one addLiquidity ix per tx (with WSOL wrap/unwrap) ──
      const totalTxs = addLiqIxs.length;
      for (let i = 0; i < addLiqIxs.length; i++) {
        if (totalTxs > 1) {
          setSuccess(`Adding liquidity... (${i + 1}/${totalTxs})`);
        }

        const tx = new Transaction();
        tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }));
        tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_FEE_MICROLAMPORTS }));

        // Create ATAs if needed (only on first tx)
        if (i === 0 && createAtaIxs.length > 0) {
          for (const ataIx of createAtaIxs) tx.add(ataIx);
        }

        // Wrap SOL — compute amount needed for THIS tx's bins
        if (needsWrap) {
          const { buildWrapSolInstructions } = await import('@/lib/sol-wrap');
          // Sum amounts for bins in this instruction
          const ixParams = addLiqIxs[i].data; // can't easily parse, use original params
          // Find which params belong to this instruction index
          let ixBinCount = 0;
          let solForThisTx = new BN(0);
          let usdcForThisTx = new BN(0);
          let paramIdx = 0;
          for (const [, params] of paramsByBinArray) {
            for (let j = 0; j < params.length; j += BINS_PER_IX) {
              if (paramIdx === i) {
                const batch = params.slice(j, j + BINS_PER_IX);
                for (const p of batch) {
                  solForThisTx = solForThisTx.add(p.amountX);
                  usdcForThisTx = usdcForThisTx.add(p.amountY);
                }
              }
              paramIdx++;
            }
          }
          if (isNativeSolX) {
            const { pre } = buildWrapSolInstructions(owner, solForThisTx.toNumber());
            pre.forEach((ix) => tx.add(ix));
          }
          if (isNativeSolY) {
            const { pre } = buildWrapSolInstructions(owner, usdcForThisTx.toNumber());
            pre.forEach((ix) => tx.add(ix));
          }
        }

        tx.add(addLiqIxs[i]);

        // Unwrap WSOL after each tx to return unused SOL
        if (needsWrap) {
          const { buildUnwrapSolInstructions } = await import('@/lib/sol-wrap');
          const closeIxs = buildUnwrapSolInstructions(owner);
          closeIxs.forEach((ix) => tx.add(ix));
        }

        const sig = await client.provider.sendAndConfirm(tx);
        if (process.env.NODE_ENV === 'development') console.log(`Add liquidity tx ${i + 1}/${totalTxs}:`, sig);

        // Wait between txs for state to settle
        if (i < addLiqIxs.length - 1) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }

      setSuccess('Liquidity added successfully');
      setAmountX('');
      setAmountY('');
      // Wait for RPC to index, then refresh twice for reliability
      await new Promise((r) => setTimeout(r, 3000));
      onSuccess();
      // Second refresh after a longer delay to catch slow indexing
      setTimeout(() => onSuccess(), 5000);
    } catch (err: any) {
      const msg = err.message || 'Failed to add liquidity';
      const stack = err.stack?.split('\n').slice(0, 5).join('\n') || '';
      setError(`${msg}\n${stack}`);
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

      {/* ── Position Size ─────────────────────── */}
      <div className="pb-5 mb-5 border-b border-white/[0.06]">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-3 flex items-center gap-2">
          <span className="w-1 h-4 bg-m-accent rounded-full" />
          Position Size
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {POSITION_SIZE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => handlePositionSizeChange(opt.value)}
              className={`rounded-lg px-2 py-3 text-center transition-all duration-150 border min-h-[44px] ${
                positionSize === opt.value
                  ? 'border-m-accent/40 bg-m-accent/10 text-m-text-primary'
                  : 'border-white/[0.06] bg-white/[0.02] text-m-text-secondary hover:border-white/[0.12]'
              }`}
            >
              <div className="flex justify-center mb-1"><PositionIcon type={opt.value} /></div>
              <div className="text-xs font-medium">{opt.label}</div>
              {opt.bins > 0 && <div className="text-[10px] text-m-text-tertiary mt-0.5">{opt.bins} bins</div>}
            </button>
          ))}
        </div>
        {(() => {
          const preset = POSITION_SIZE_OPTIONS.find(o => o.value === positionSize);
          if (!preset) return null;
          
          // Calculate price range for the selected preset
          let priceRangeText = '';
          if (preset.value !== 'custom' && preset.bins > 0) {
            const half = Math.floor(preset.bins / 2);
            const lowerBinId = pool.activeBinId - half;
            const upperBinId = pool.activeBinId + half;
            const lowerPrice = binIdToPrice(lowerBinId, pool.binStep, decX, decY);
            const upperPrice = binIdToPrice(upperBinId, pool.binStep, decX, decY);
            
            if (lowerPrice > 0 && upperPrice > 0) {
              priceRangeText = `${formatUsd(lowerPrice)} - ${formatUsd(upperPrice)}`;
            }
          }
          
          return (
            <div className="mt-3 space-y-1">
              <p className="text-xs text-m-text-secondary">{preset.desc}</p>
              {priceRangeText && (
                <p className="text-xs font-medium text-m-accent">Range: {priceRangeText}</p>
              )}
              {preset.efficiency && (
                <p className="text-xs font-medium text-m-text-tertiary">{preset.efficiency}</p>
              )}
            </div>
          );
        })()}
      </div>

      {/* ── Auto-Shift ─────────────────────────── */}
      <div className="pb-5 mb-5 border-b border-white/[0.06]">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-3 flex items-center gap-2">
          <span className="w-1 h-4 bg-m-accent rounded-full" />
          Auto-Shift
        </div>
        {distributionType === 'bid-ask' ? (
          <div className="px-3 py-2 rounded-lg bg-white/[0.03] border border-white/[0.06]">
            <p className="text-[11px] text-m-text-tertiary">
              Bid-Ask shape locks to <span className="text-m-text-secondary font-medium">Static</span> — auto-shifting would distort the intentional U-shaped distribution.
            </p>
          </div>
        ) : (
          <>
            {/* On/Off toggle */}
            <button
              onClick={() => setShiftMode(shiftMode === 0 ? 3 : 0)}
              className={`w-full rounded-lg px-4 py-3 text-left transition-all duration-150 border mb-2 ${
                shiftMode !== 0
                  ? 'border-m-accent/40 bg-m-accent/10 text-m-text-primary'
                  : 'border-white/[0.06] bg-white/[0.02] text-m-text-secondary hover:border-white/[0.12]'
              }`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium">{shiftMode !== 0 ? 'Auto-Shift On' : 'Auto-Shift Off'}</div>
                  <div className="text-[11px] text-m-text-tertiary mt-0.5">
                    {shiftMode !== 0
                      ? 'Position will automatically follow price movements'
                      : 'Position stays fixed in place'}
                  </div>
                </div>
                <div className={`w-8 h-4 rounded-full transition-colors ${shiftMode !== 0 ? 'bg-m-accent' : 'bg-white/10'}`}>
                  <div className={`w-3.5 h-3.5 rounded-full bg-white shadow-sm transition-transform mt-[1px] ${shiftMode !== 0 ? 'translate-x-[17px]' : 'translate-x-[1px]'}`} />
                </div>
              </div>
            </button>

            {/* Direction sub-options when enabled */}
            {shiftMode !== 0 && (
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { value: 3, label: '↔ Both', desc: 'Follows both directions' },
                  { value: 1, label: 'Right →', desc: 'Price increases only' },
                  { value: 2, label: '← Left', desc: 'Price decreases only' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => setShiftMode(opt.value)}
                    className={`rounded-lg px-2 py-2 text-center transition-all duration-150 border ${
                      shiftMode === opt.value
                        ? 'border-m-accent/40 bg-m-accent/10 text-m-text-primary'
                        : 'border-white/[0.06] bg-white/[0.02] text-m-text-secondary hover:border-white/[0.12]'
                    }`}
                  >
                    <div className="text-xs font-medium">{opt.label}</div>
                    <div className="text-[10px] text-m-text-tertiary mt-0.5 leading-tight">{opt.desc}</div>
                  </button>
                ))}
              </div>
            )}

            {shiftMode === 0 && positionSize === 'sniper' && (
              <div className="mt-2 px-3 py-2 rounded-lg bg-m-accent-warn/5 border border-m-accent-warn/20">
                <p className="text-[11px] text-m-accent-warn">
                  Sniper positions without auto-shift may go out of range quickly.
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Price Range Section ──────────────────── */}
      <div className="pb-5 mb-5 border-b border-white/[0.06]">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-3 flex items-center gap-2">
          <span className="w-1 h-4 bg-m-accent rounded-full" />
          Price Range
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <Input
              label="Min Price"
              type="text"
              inputMode="decimal"
              placeholder={formatUsd(activePrice * 0.95)}
              value={minPrice}
              onChange={(e) => {
                const v = e.target.value.replace(/[^0-9.]/g, '');
                const parts = v.split('.');
                setMinPrice(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : v);
                setPositionSize('custom');
              }}
            />
            <div className="text-[10px] text-m-text-tertiary mt-1 font-mono">
              Bin {lowerBin}
            </div>
          </div>
          <div>
            <Input
              label="Max Price"
              type="text"
              inputMode="decimal"
              placeholder={formatUsd(activePrice * 1.05)}
              value={maxPrice}
              onChange={(e) => {
                const v = e.target.value.replace(/[^0-9.]/g, '');
                const parts = v.split('.');
                setMaxPrice(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : v);
                setPositionSize('custom');
              }}
            />
            <div className="text-[10px] text-m-text-tertiary mt-1 font-mono">
              Bin {upperBin}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 mt-3">
          <span className="text-xs text-m-text-secondary font-medium">
            Current: {formatUsd(activePrice)}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              handlePositionSizeChange(positionSize === 'custom' ? 'standard' : positionSize);
            }}
          >
            Center on active
          </Button>
        </div>
        {(() => {
          const lowerBinId = parseInt(lowerBin);
          const upperBinId = parseInt(upperBin);
          const numBins = upperBinId - lowerBinId + 1;
          
          const warningDisplay = !isNaN(numBins) && numBins > 32 && numBins <= 64 ? (
            <p className="text-xs text-m-accent-warn mt-2">
              Wide range ({numBins} bins) — consider narrower for better capital efficiency
            </p>
          ) : null;
          
          return warningDisplay;
        })()}
      </div>

      {/* ── Distribution Type ─────────────────── */}
      <div className="pb-5 mb-5 border-b border-white/[0.06]">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-3 flex items-center gap-2">
          <span className="w-1 h-4 bg-m-accent rounded-full" />
          Distribution
        </div>
        <div className="grid grid-cols-2 gap-2">
          {DISTRIBUTION_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => {
                setDistributionType(opt.value);
                // Bid-ask shape must be static — auto-shifting doesn't make sense
                // for a U-shaped distribution (it would distort the intentional shape)
                if (opt.value === 'bid-ask') setShiftMode(0);
              }}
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
            <Input label={`Amount ${getTokenSymbol(pool.tokenMintX.toBase58())}`} type="text" placeholder="0.0"
              inputMode="decimal"
              value={amountX} onChange={(e) => {
                const v = e.target.value.replace(/[^0-9.]/g, '');
                // Allow only one decimal point
                const parts = v.split('.');
                setAmountX(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : v);
              }} />
            {balanceX && (
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-xs text-m-text-tertiary">
                  Balance: {formatBN(balanceX, decimalsX)}
                </span>
                <button
                  className="rounded-full px-3 py-0.5 bg-white/[0.04] hover:bg-m-accent/10 text-m-accent text-xs font-medium transition-all duration-snap"
                  onClick={() => setAmountX(formatBN(balanceX, decimalsX).replace(/,/g, ''))}
                >
                  MAX
                </button>
              </div>
            )}
          </div>
          <div>
            <Input label={`Amount ${getTokenSymbol(pool.tokenMintY.toBase58())}`} type="text" placeholder="0.0"
              inputMode="decimal"
              value={amountY} onChange={(e) => {
                const v = e.target.value.replace(/[^0-9.]/g, '');
                const parts = v.split('.');
                setAmountY(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : v);
              }} />
            {balanceY && (
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-xs text-m-text-tertiary">
                  Balance: {formatBN(balanceY, decimalsY)}
                </span>
                <button
                  className="rounded-full px-3 py-0.5 bg-white/[0.04] hover:bg-m-accent/10 text-m-accent text-xs font-medium transition-all duration-snap"
                  onClick={() => setAmountY(formatBN(balanceY, decimalsY).replace(/,/g, ''))}
                >
                  MAX
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Rent cost estimate */}
      <div className="px-3 py-2 rounded-lg bg-white/[0.02] border border-white/[0.06] text-[11px] text-m-text-tertiary space-y-1">
        <div className="flex justify-between">
          <span>Position rent (refundable on close)</span>
          <span className="font-mono">~0.019 SOL</span>
        </div>
        <div className="flex justify-between text-m-text-secondary font-medium pt-1 border-t border-white/[0.04]">
          <span>Est. account cost</span>
          <span className="font-mono">~0.019 SOL</span>
        </div>
      </div>

      <Button variant="primary" size="lg" className="w-full" loading={loading}
        disabled={false} onClick={handleSubmit}>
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
