'use client';

import { useState, useMemo, useCallback } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import type { PoolState, BinArray } from '@sdk/types';
import { binIdToBinArrayIndex } from '@sdk/pda';
import { useMnm } from '@/hooks/useMnm';
import { useSwapPreview } from '@/hooks/useSwapPreview';
import { useTokenAccounts } from '@/hooks/useTokenAccounts';
import { buildWrapSolInstructions, buildUnwrapSolInstructions } from '@/lib/sol-wrap';
import { PRIORITY_FEE_MICROLAMPORTS } from '@/lib/constants';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { SwapPreview } from './SwapPreview';
import { formatBN, getTokenSymbol } from '@/lib/format';
import { TokenLogo } from '@/components/ui/TokenLogo';

function parseDecimalToBN(value: string, decimals: number): BN {
  if (!value || value === '.' || value === '') return new BN(0);
  const parts = value.split('.');
  const whole = parts[0] || '0';
  let frac = parts[1] || '';
  frac = frac.slice(0, decimals).padEnd(decimals, '0');
  const raw = whole + frac;
  return new BN(raw.replace(/^0+/, '') || '0');
}

interface SwapPanelProps {
  pool: PoolState;
  poolAddress: PublicKey;
  binArray: BinArray | null;
  onSwapComplete?: () => void;
}

type SwapStage = 'idle' | 'building' | 'signing' | 'submitted' | 'confirming' | 'finalized' | 'error';

const SLIPPAGE_PRESETS = [10, 50, 100]; // 0.1%, 0.5%, 1% in bps
const SLIPPAGE_LABELS = ['0.1%', '0.5%', '1%'];

export function SwapPanel({
  pool,
  poolAddress,
  binArray,
  onSwapComplete,
}: SwapPanelProps) {
  const client = useMnm();
  const { publicKey } = useWallet();
  const { setVisible } = useWalletModal();
  const [amountStr, setAmountStr] = useState('');
  const [swapXtoY, setSwapXtoY] = useState(true);
  const [swapStage, setSwapStage] = useState<SwapStage>('idle');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [lastSig, setLastSig] = useState('');
  const [slippageBps, setSlippageBps] = useState(50); // default 0.5%
  const [customSlippage, setCustomSlippage] = useState('');
  const [showSlippage, setShowSlippage] = useState(false);

  const { balanceX, balanceY, tokenAccountX, tokenAccountY, decimalsX, decimalsY, isNativeSolX, isNativeSolY } =
    useTokenAccounts(pool.tokenMintX, pool.tokenMintY);

  const decimalsIn = swapXtoY ? decimalsX : decimalsY;

  const amountIn = useMemo(() => {
    if (!amountStr) return null;
    try {
      const bn = parseDecimalToBN(amountStr, decimalsIn);
      return bn.isZero() ? null : bn;
    } catch {
      return null;
    }
  }, [amountStr, decimalsIn]);

  const preview = useSwapPreview(amountIn, swapXtoY, binArray, pool);

  const balance = swapXtoY ? balanceX : balanceY;
  const mintIn = swapXtoY ? pool.tokenMintX : pool.tokenMintY;
  const mintOut = swapXtoY ? pool.tokenMintY : pool.tokenMintX;
  const mintInStr = mintIn.toBase58();
  const mintOutStr = mintOut.toBase58();
  const symbolIn = getTokenSymbol(mintInStr);
  const symbolOut = getTokenSymbol(mintOutStr);

  const isSwapping = swapStage !== 'idle' && swapStage !== 'error' && swapStage !== 'finalized';

  const stageLabel: Record<SwapStage, string> = {
    idle: 'Swap',
    building: 'Building...',
    signing: 'Signing...',
    submitted: 'Submitted',
    confirming: 'Confirming...',
    finalized: 'Done',
    error: 'Swap',
  };

  const handleSwap = useCallback(async () => {
    if (!publicKey || !amountIn || !preview.amountOut) return;

    setSwapStage('building');
    setError('');
    setSuccess('');

    try {
      const { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, NATIVE_MINT } = await import('@solana/spl-token');

      const minAmountOut = preview.amountOut.mul(new BN(10000 - slippageBps)).div(new BN(10000));
      const binArrayIndex = binIdToBinArrayIndex(pool.activeBinId);

      const isInputNativeSol = swapXtoY ? isNativeSolX : isNativeSolY;
      const isOutputNativeSol = swapXtoY ? isNativeSolY : isNativeSolX;

      // Resolve token accounts — derive ATAs if wallet doesn't have them yet
      const resolvedTokenAccountX = tokenAccountX ?? getAssociatedTokenAddressSync(
        isNativeSolX ? NATIVE_MINT : pool.tokenMintX, publicKey
      );
      const resolvedTokenAccountY = tokenAccountY ?? getAssociatedTokenAddressSync(
        isNativeSolY ? NATIVE_MINT : pool.tokenMintY, publicKey
      );

      setSwapStage('signing');

      let sig: string;

      if (isInputNativeSol || isOutputNativeSol) {
        // Manual transaction with WSOL wrap/unwrap
        const { Transaction, ComputeBudgetProgram } = await import('@solana/web3.js');
        const tx = new Transaction();

        // Priority fee
        tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }));
        tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_FEE_MICROLAMPORTS }));

        // Create ATAs if needed for non-native tokens
        if (!tokenAccountX && !isNativeSolX) {
          tx.add(createAssociatedTokenAccountIdempotentInstruction(publicKey, resolvedTokenAccountX, publicKey, pool.tokenMintX));
        }
        if (!tokenAccountY && !isNativeSolY) {
          tx.add(createAssociatedTokenAccountIdempotentInstruction(publicKey, resolvedTokenAccountY, publicKey, pool.tokenMintY));
        }

        // Wrap SOL if input is native
        if (isInputNativeSol) {
          const { pre, post: wrapPost } = buildWrapSolInstructions(publicKey, amountIn.toNumber());
          pre.forEach((ix) => tx.add(ix));
        }

        // Create output WSOL ATA if output is native SOL
        if (isOutputNativeSol) {
          const outAta = getAssociatedTokenAddressSync(NATIVE_MINT, publicKey);
          tx.add(createAssociatedTokenAccountIdempotentInstruction(publicKey, outAta, publicKey, NATIVE_MINT));
        }

        // Build swap instruction via SDK (get the transaction, extract instruction)
        const swapTx = await client.program.methods
          .swap(amountIn, minAmountOut, swapXtoY)
          .accounts({
            pool: poolAddress,
            tickMap: (await import('@sdk/pda')).getTickMapAddress(poolAddress, client.programId)[0],
            binArray: (await import('@sdk/pda')).getBinArrayAddress(poolAddress, binArrayIndex, client.programId)[0],
            tokenMintX: pool.tokenMintX,
            tokenMintY: pool.tokenMintY,
            tokenVaultX: (await import('@sdk/pda')).getVaultAddress(poolAddress, true, client.programId)[0],
            tokenVaultY: (await import('@sdk/pda')).getVaultAddress(poolAddress, false, client.programId)[0],
            userTokenIn: swapXtoY ? resolvedTokenAccountX : resolvedTokenAccountY,
            userTokenOut: swapXtoY ? resolvedTokenAccountY : resolvedTokenAccountX,
            user: publicKey,
            tokenProgramIn: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),  // SPL Token program
            tokenProgramOut: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),  // SPL Token program
          })
          .transaction();

        swapTx.instructions.forEach((ix) => tx.add(ix));

        // Unwrap: close WSOL accounts to recover SOL
        if (isInputNativeSol) {
          // Close input WSOL ATA after swap (leftover SOL returns to wallet)
          const closeIxs = buildUnwrapSolInstructions(publicKey);
          closeIxs.forEach((ix) => tx.add(ix));
        } else if (isOutputNativeSol) {
          // Close output WSOL ATA to unwrap received WSOL back to SOL
          const closeIxs = buildUnwrapSolInstructions(publicKey);
          closeIxs.forEach((ix) => tx.add(ix));
        }

        const connection = client.provider.connection;
        const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
        tx.recentBlockhash = blockhash;
        tx.feePayer = publicKey;

        sig = await client.provider.sendAndConfirm(tx, [], { commitment: 'confirmed' });
      } else {
        // Normal SPL token swap (no wrapping needed)
        sig = await client.swap(
          poolAddress,
          binArrayIndex,
          amountIn,
          minAmountOut,
          swapXtoY,
          swapXtoY ? resolvedTokenAccountX : resolvedTokenAccountY,
          swapXtoY ? resolvedTokenAccountY : resolvedTokenAccountX,
          pool.tokenMintX,
          pool.tokenMintY
        );
      }

      setSwapStage('submitted');

      const connection = client.provider.connection;
      const { blockhash, lastValidBlockHeight } =
        await connection.getLatestBlockhash('confirmed');

      setSwapStage('confirming');

      // Soft timeout: show "Still confirming..." after 30s without erroring
      const slowTimer = setTimeout(() => {
        setSuccess('Still confirming...');
      }, 30_000);

      const confirmation = await connection.confirmTransaction(
        { signature: sig, blockhash, lastValidBlockHeight },
        'confirmed'
      );

      clearTimeout(slowTimer);

      if (confirmation.value.err) {
        throw new Error(
          `Transaction failed: ${JSON.stringify(confirmation.value.err)}`
        );
      }

      setSwapStage('finalized');
      setLastSig(sig);
      setSuccess(`Confirmed: ${sig.slice(0, 8)}...`);
      setAmountStr('');
      onSwapComplete?.();

      // Reset after showing finalized
      setTimeout(() => setSwapStage('idle'), 2000);
    } catch (err: any) {
      setSwapStage('error');
      setError(err.message || 'Swap failed');
      setTimeout(() => setSwapStage('idle'), 100);
    }
  }, [
    publicKey,
    amountIn,
    preview.amountOut,
    tokenAccountX,
    tokenAccountY,
    pool.activeBinId,
    swapXtoY,
    slippageBps,
    client,
    poolAddress,
    onSwapComplete,
  ]);

  const handleSlippagePreset = (bps: number) => {
    setSlippageBps(bps);
    setCustomSlippage('');
  };

  const handleCustomSlippage = (val: string) => {
    const clean = val.replace(/[^0-9.]/g, '');
    setCustomSlippage(clean);
    const parsed = parseFloat(clean);
    if (!isNaN(parsed) && parsed > 0 && parsed <= 50) {
      setSlippageBps(Math.round(parsed * 100));
    }
  };

  return (
    <Card variant="glass" className="sticky top-24">
      <h2 className="text-lg font-heading font-semibold text-m-text-primary mb-4">Swap</h2>

      {/* Direction toggle */}
      <button
        onClick={() => {
          setSwapXtoY(!swapXtoY);
          setAmountStr('');
          setError('');
          setSuccess('');
        }}
        className="w-full flex items-center justify-between p-3 mb-4 rounded-xl
          bg-white/[0.03] border border-white/[0.06]
          hover:border-m-accent/20 hover:bg-white/[0.05]
          transition-all duration-flow ease-flow group"
      >
        <span className={`text-sm font-semibold transition-colors duration-snap flex items-center gap-1.5 min-w-0 ${
          swapXtoY ? 'text-m-accent' : 'text-m-text-secondary'
        }`}>
          <TokenLogo mint={mintInStr} symbol={symbolIn} size="sm" />
          <span className="truncate">{symbolIn}</span>
        </span>
        <span className="text-m-accent group-hover:scale-110 transition-transform duration-snap flex-shrink-0">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
            <path d="M4 10h12m0 0l-3-3m3 3l-3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </span>
        <span className={`text-sm font-semibold transition-colors duration-snap flex items-center gap-1.5 min-w-0 ${
          !swapXtoY ? 'text-m-accent' : 'text-m-text-secondary'
        }`}>
          <span className="truncate">{symbolOut}</span>
          <TokenLogo mint={mintOutStr} symbol={symbolOut} size="sm" />
        </span>
      </button>

      {/* Amount input */}
      <div className="relative">
        <Input
          label={`Amount In (${symbolIn})`}
          type="text"
          inputMode="decimal"
          placeholder="0.0"
          value={amountStr}
          onChange={(e) => {
            const v = e.target.value.replace(/[^0-9.]/g, '');
            const parts = v.split('.');
            setAmountStr(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : v);
            setError('');
            setSuccess('');
          }}
          className="text-xl font-semibold"
        />
        {balance && (
          <div className="flex items-center gap-2 mt-1">
            <span className="text-xs text-m-text-tertiary font-mono tabular-nums">
              Balance: {formatBN(balance, decimalsIn)}
            </span>
            <button
              className="text-xs text-m-accent hover:text-m-accent-hot transition-colors duration-snap"
              onClick={() => setAmountStr(formatBN(balance, decimalsIn))}
            >
              MAX
            </button>
          </div>
        )}
      </div>

      {/* Slippage control */}
      <div className="mt-3">
        <button
          onClick={() => setShowSlippage(!showSlippage)}
          className="text-xs text-m-text-tertiary hover:text-m-text-secondary transition-colors duration-snap flex items-center gap-1"
        >
          Slippage: {(slippageBps / 100).toFixed(1)}%
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            className={`transition-transform duration-snap ${showSlippage ? 'rotate-180' : ''}`}
          >
            <path d="M3 5l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
        <div className={`overflow-hidden transition-all duration-200 ease-snap ${
          showSlippage ? 'max-h-20 opacity-100 mt-2' : 'max-h-0 opacity-0'
        }`}>
          <div className="flex items-center gap-1.5">
            {SLIPPAGE_PRESETS.map((bps, i) => (
              <button
                key={bps}
                onClick={() => handleSlippagePreset(bps)}
                className={`px-3 py-1 text-xs rounded-full font-mono transition-all duration-snap ${
                  slippageBps === bps && !customSlippage
                    ? 'bg-m-accent-hot/15 text-m-accent-hot font-semibold border border-m-accent-hot/25'
                    : 'bg-white/[0.03] text-m-text-secondary border border-white/[0.06] hover:border-white/[0.12]'
                }`}
              >
                {SLIPPAGE_LABELS[i]}
              </button>
            ))}
            <input
              type="text"
              placeholder="Custom"
              value={customSlippage}
              onChange={(e) => handleCustomSlippage(e.target.value)}
              className="w-16 px-2 py-1 text-xs font-mono glass-input rounded-full
                text-m-text-primary placeholder:text-m-text-tertiary
                focus:outline-none transition-all duration-snap"
            />
            <span className="text-xs text-m-text-tertiary">%</span>
          </div>
        </div>
      </div>

      {/* Preview */}
      <SwapPreview
        amountOut={preview.amountOut}
        fee={preview.fee}
        priceImpact={preview.priceImpact}
        symbolOut={symbolOut}
      />

      {/* Swap lifecycle stages indicator */}
      {isSwapping && (
        <div className="mt-3 flex items-center gap-2">
          {(['building', 'signing', 'submitted', 'confirming', 'finalized'] as string[]).map((stage) => {
            const stageOrder: Record<string, number> = {
              building: 0, signing: 1, submitted: 2, confirming: 3, finalized: 4,
            };
            const currentIdx = stageOrder[swapStage] ?? -1;
            const stageIdx = stageOrder[stage] ?? -1;
            const isCompleted = stageIdx < currentIdx;
            const isCurrent = stage === swapStage;

            return (
              <div key={stage} className="flex items-center gap-1">
                <div
                  className={`w-3 h-3 rounded-full transition-all duration-flow ${
                    isCompleted
                      ? 'bg-m-accent-hot'
                      : isCurrent
                        ? 'bg-m-accent animate-pulse'
                        : 'bg-m-border'
                  }`}
                />
                <span
                  className={`text-[10px] font-mono uppercase tracking-wider ${
                    isCurrent ? 'text-m-accent' : isCompleted ? 'text-m-accent-hot' : 'text-m-text-tertiary'
                  }`}
                >
                  {stage}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Swap button */}
      <div className="mt-4">
        {!publicKey ? (
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            onClick={() => setVisible(true)}
          >
            Connect Wallet
          </Button>
        ) : (
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            loading={isSwapping || preview.loading}
            disabled={!amountIn || !preview.amountOut}
            onClick={handleSwap}
          >
            {stageLabel[swapStage]}
          </Button>
        )}
      </div>

      {/* Status messages */}
      {error && (
        <div className="mt-3 px-3 py-2 rounded-lg border border-m-accent-danger/30 bg-m-accent-danger/5">
          <p className="text-sm text-m-accent-danger font-mono">{error}</p>
        </div>
      )}
      {success && (
        <div className="mt-3 px-4 py-3 rounded-xl border border-m-accent-hot/30 bg-m-accent-hot/5">
          <div className="flex items-center justify-between">
            <p className="text-sm text-m-accent-hot font-mono">{success}</p>
            {success.startsWith('Confirmed:') && (
              <button
                onClick={() => navigator.clipboard.writeText(lastSig)}
                className="text-xs text-m-accent-hot/60 hover:text-m-accent-hot transition-colors"
                title="Copy signature"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                  <rect x="4.5" y="4.5" width="8" height="8" rx="1.5"/>
                  <path d="M9.5 4.5V3a1.5 1.5 0 0 0-1.5-1.5H3A1.5 1.5 0 0 0 1.5 3v5A1.5 1.5 0 0 0 3 9.5h1.5"/>
                </svg>
              </button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
