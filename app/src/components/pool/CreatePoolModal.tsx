'use client';

import { useState, useMemo, useCallback, useEffect } from 'react';
import { PublicKey } from '@solana/web3.js';
import BN from 'bn.js';
import { MintLayout } from '@solana/spl-token';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { useMnm } from '@/hooks/useMnm';
import { FEE_TIERS, type FeeTier } from '@/lib/pool-registry';
import { TOKEN_SYMBOLS, NATIVE_SOL_MINT } from '@/lib/constants';
import { formatAddress, formatPriceNumber } from '@/lib/format';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Spinner } from '@/components/ui/Spinner';

/* ------------------------------------------------------------------ */
/*  Well-known tokens for quick-select                                */
/* ------------------------------------------------------------------ */

const WELL_KNOWN_TOKENS = Object.entries(TOKEN_SYMBOLS)
  .filter(([, symbol]) => ['SOL', 'USDC', 'USDT'].includes(symbol))
  .map(([mint, symbol]) => ({ mint, symbol }));

/* ------------------------------------------------------------------ */
/*  Creation step tracking                                            */
/* ------------------------------------------------------------------ */

type CreationStep = 'idle' | 'creating' | 'done' | 'error';

const STEP_LABELS: Record<CreationStep, string> = {
  idle: '',
  creating: 'Creating pool & enabling auto-shift (2 transactions)...',
  done: 'Pool created successfully!',
  error: 'Creation failed',
};

/* ------------------------------------------------------------------ */
/*  Props                                                             */
/* ------------------------------------------------------------------ */

interface CreatePoolModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (poolAddress: PublicKey) => void;
}

/* ------------------------------------------------------------------ */
/*  Component                                                         */
/* ------------------------------------------------------------------ */

/** Well-known token decimals to avoid RPC calls for common mints. */
const KNOWN_DECIMALS: Record<string, number> = {
  'So11111111111111111111111111111111111111112': 9,  // SOL
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v': 6,  // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB': 6,  // USDT
};

export function CreatePoolModal({ isOpen, onClose, onSuccess }: CreatePoolModalProps) {
  const client = useMnm();
  const { connection } = useConnection();
  const { publicKey, connected } = useWallet();
  const { setVisible } = useWalletModal();

  // Form state
  const [mintXInput, setMintXInput] = useState('');
  const [mintYInput, setMintYInput] = useState('');
  const [selectedTierIndex, setSelectedTierIndex] = useState(2); // Default to Standard
  const [activeBinIdInput, setActiveBinIdInput] = useState('');

  // Creation state
  const [creationStep, setCreationStep] = useState<CreationStep>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [createdPoolAddress, setCreatedPoolAddress] = useState<PublicKey | null>(null);

  const selectedTier = FEE_TIERS[selectedTierIndex];

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      setCreationStep('idle');
      setErrorMessage('');
      setCreatedPoolAddress(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      return () => { document.body.style.overflow = ''; };
    }
  }, [isOpen]);

  // Validate mints
  const mintX = useMemo(() => {
    try {
      return mintXInput ? new PublicKey(mintXInput) : null;
    } catch {
      return null;
    }
  }, [mintXInput]);

  const mintY = useMemo(() => {
    try {
      return mintYInput ? new PublicKey(mintYInput) : null;
    } catch {
      return null;
    }
  }, [mintYInput]);

  // Fetch token decimals for the selected mints
  const [decimalsX, setDecimalsX] = useState<number | null>(null);
  const [decimalsY, setDecimalsY] = useState<number | null>(null);

  useEffect(() => {
    if (!mintX) { setDecimalsX(null); return; }
    const addr = mintX.toBase58();
    if (KNOWN_DECIMALS[addr] !== undefined) { setDecimalsX(KNOWN_DECIMALS[addr]); return; }
    connection.getAccountInfo(mintX).then((info) => {
      if (info) setDecimalsX(MintLayout.decode(info.data.slice(0, 82)).decimals);
    }).catch(() => setDecimalsX(null));
  }, [mintX?.toBase58(), connection]);

  useEffect(() => {
    if (!mintY) { setDecimalsY(null); return; }
    const addr = mintY.toBase58();
    if (KNOWN_DECIMALS[addr] !== undefined) { setDecimalsY(KNOWN_DECIMALS[addr]); return; }
    connection.getAccountInfo(mintY).then((info) => {
      if (info) setDecimalsY(MintLayout.decode(info.data.slice(0, 82)).decimals);
    }).catch(() => setDecimalsY(null));
  }, [mintY?.toBase58(), connection]);

  const activeBinId = useMemo(() => {
    const n = parseInt(activeBinIdInput, 10);
    return isNaN(n) ? null : n;
  }, [activeBinIdInput]);

  // Compute starting price
  const startingPrice = useMemo(() => {
    if (activeBinId === null || !selectedTier) return null;
    try {
      const priceQ64 = getPriceFromBinId(activeBinId, selectedTier.binStep);
      return priceToDecimal(priceQ64);
    } catch {
      return null;
    }
  }, [activeBinId, selectedTier]);

  const canCreate =
    connected &&
    mintX !== null &&
    mintY !== null &&
    activeBinId !== null &&
    mintXInput !== mintYInput &&
    creationStep === 'idle';

  // Swap mint inputs
  const handleSwapMints = useCallback(() => {
    const tmp = mintXInput;
    setMintXInput(mintYInput);
    setMintYInput(tmp);
  }, [mintXInput, mintYInput]);

  // Quick-select token
  const handleQuickSelect = useCallback(
    (mint: string, slot: 'x' | 'y') => {
      if (slot === 'x') {
        setMintXInput(mint);
      } else {
        setMintYInput(mint);
      }
    },
    []
  );

  // Create pool
  const handleCreate = useCallback(async () => {
    if (!mintX || !mintY || activeBinId === null || !selectedTier) return;

    setCreationStep('creating');
    setErrorMessage('');

    try {
      const poolAddress = await client.createPool(
        mintX,
        mintY,
        selectedTier.binStep,
        activeBinId,
        selectedTier.protocolFeeBps,
        selectedTier.lpFeeBps,
      );

      // Enable auto-shift (mode 3 = both directions) by default
      try {
        await client.configureShift(
          poolAddress,
          1,              // shiftEnabled = 1 (on)
          3,              // shiftDefaultMode = 3 (both directions)
          1,              // maxShiftBins = 1
          new BN(0),      // shiftCooldownSlots = 0 (no cooldown)
        );
      } catch (shiftErr: any) {
        // Non-fatal: pool is created but shift config failed
        console.warn('Pool created but configureShift failed:', shiftErr);
      }

      setCreationStep('done');
      setCreatedPoolAddress(poolAddress);
      onSuccess(poolAddress);
    } catch (err: any) {
      setCreationStep('error');
      setErrorMessage(err.message || 'Failed to create pool');
    }
  }, [client, mintX, mintY, activeBinId, selectedTier, onSuccess]);

  if (!isOpen) return null;

  const isCreating = creationStep !== 'idle' && creationStep !== 'done' && creationStep !== 'error';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-m-void/80 backdrop-blur-sm"
        onClick={isCreating ? undefined : onClose}
      />

      {/* Modal */}
      <div className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto glass-modal rounded-2xl animate-slide-up">
        {/* Close button */}
        <button
          onClick={isCreating ? undefined : onClose}
          disabled={isCreating}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/[0.05] border border-white/[0.08] flex items-center justify-center text-m-text-tertiary hover:text-m-text-primary hover:bg-white/[0.1] transition-all duration-200 z-10 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        <div className="p-6">
          <h2 className="text-xl font-heading font-bold text-m-text-primary mb-1">
            Create New Pool
          </h2>
          <p className="text-sm text-m-text-secondary mb-6">
            Initialize a new MnM AMM liquidity pool
          </p>

          {/* Wallet check */}
          {!connected ? (
            <div className="flex flex-col items-center py-10">
              <p className="text-m-text-secondary text-sm mb-4">
                Connect your wallet to create a pool.
              </p>
              <Button onClick={() => setVisible(true)}>Connect Wallet</Button>
            </div>
          ) : creationStep === 'done' && createdPoolAddress ? (
            /* Success state */
            <div className="flex flex-col items-center py-8">
              <div className="w-14 h-14 rounded-full bg-m-accent-hot/15 flex items-center justify-center mb-4">
                <svg className="w-7 h-7 text-m-accent-hot" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              </div>
              <h3 className="text-m-text-primary font-heading font-semibold text-lg mb-2">
                Pool Created!
              </h3>
              <p className="text-m-text-secondary text-sm mb-2">
                Your pool is ready for liquidity.
              </p>
              <p className="text-xs font-mono text-m-text-tertiary mb-6">
                {createdPoolAddress.toBase58()}
              </p>
              <div className="flex gap-3">
                <Button
                  variant="secondary"
                  onClick={onClose}
                >
                  Close
                </Button>
                <Button
                  onClick={() => {
                    window.location.href = `/pool/${createdPoolAddress.toBase58()}`;
                  }}
                >
                  View Pool
                </Button>
              </div>
            </div>
          ) : (
            /* Form */
            <div className="space-y-5">
              {/* Token Pair */}
              <div>
                <label className="block text-xs text-m-text-tertiary uppercase tracking-wider mb-2">
                  Token Pair
                </label>

                {/* Mint X */}
                <div className="mb-2">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="text-xs text-m-text-secondary font-medium">Token X</span>
                    <div className="flex gap-1">
                      {WELL_KNOWN_TOKENS.map((t) => (
                        <button
                          key={`x-${t.mint}`}
                          onClick={() => handleQuickSelect(t.mint, 'x')}
                          disabled={isCreating}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono transition-all duration-200 cursor-pointer disabled:cursor-not-allowed
                            ${
                              mintXInput === t.mint
                                ? 'bg-m-accent/15 text-m-accent border border-m-accent/25'
                                : 'bg-white/[0.03] text-m-text-tertiary border border-white/[0.06] hover:border-white/[0.12] hover:text-m-text-secondary'
                            }
                          `}
                        >
                          {t.symbol}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="text"
                    placeholder="Mint address (base58)"
                    value={mintXInput}
                    onChange={(e) => setMintXInput(e.target.value.trim())}
                    disabled={isCreating}
                    className="w-full glass-input rounded-xl px-3 py-2.5 text-sm font-mono text-m-text-primary placeholder:text-m-text-tertiary focus:outline-none disabled:opacity-40"
                  />
                  {mintXInput && !mintX && (
                    <p className="text-xs text-m-accent-danger mt-1">Invalid mint address</p>
                  )}
                </div>

                {/* Swap button */}
                <div className="flex justify-center my-1">
                  <button
                    onClick={handleSwapMints}
                    disabled={isCreating}
                    className="w-8 h-8 rounded-full bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-m-text-tertiary hover:text-m-accent hover:border-m-accent/30 transition-all duration-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
                    </svg>
                  </button>
                </div>

                {/* Mint Y */}
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="text-xs text-m-text-secondary font-medium">Token Y</span>
                    <div className="flex gap-1">
                      {WELL_KNOWN_TOKENS.map((t) => (
                        <button
                          key={`y-${t.mint}`}
                          onClick={() => handleQuickSelect(t.mint, 'y')}
                          disabled={isCreating}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono transition-all duration-200 cursor-pointer disabled:cursor-not-allowed
                            ${
                              mintYInput === t.mint
                                ? 'bg-m-accent/15 text-m-accent border border-m-accent/25'
                                : 'bg-white/[0.03] text-m-text-tertiary border border-white/[0.06] hover:border-white/[0.12] hover:text-m-text-secondary'
                            }
                          `}
                        >
                          {t.symbol}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="text"
                    placeholder="Mint address (base58)"
                    value={mintYInput}
                    onChange={(e) => setMintYInput(e.target.value.trim())}
                    disabled={isCreating}
                    className="w-full glass-input rounded-xl px-3 py-2.5 text-sm font-mono text-m-text-primary placeholder:text-m-text-tertiary focus:outline-none disabled:opacity-40"
                  />
                  {mintYInput && !mintY && (
                    <p className="text-xs text-m-accent-danger mt-1">Invalid mint address</p>
                  )}
                </div>

                {mintXInput && mintYInput && mintXInput === mintYInput && (
                  <p className="text-xs text-m-accent-danger mt-2">Token X and Token Y must be different</p>
                )}
              </div>

              {/* Fee Tier Selector */}
              <div>
                <label className="block text-xs text-m-text-tertiary uppercase tracking-wider mb-2">
                  Fee Tier
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {FEE_TIERS.map((tier, i) => (
                    <button
                      key={tier.binStep}
                      onClick={() => setSelectedTierIndex(i)}
                      disabled={isCreating}
                      className={`flex flex-col items-center gap-1 px-2 py-3.5 rounded-xl text-center transition-all duration-200 cursor-pointer disabled:cursor-not-allowed border
                        ${
                          selectedTierIndex === i
                            ? 'bg-m-accent-hot/15 text-m-accent-hot border-m-accent-hot/30 shadow-sm shadow-m-accent-hot/10'
                            : 'bg-white/[0.03] text-m-text-secondary border-white/[0.06] hover:border-white/[0.12] hover:text-m-text-primary'
                        }
                      `}
                    >
                      <span className={`w-2 h-2 rounded-full mb-0.5 ${
                        tier.binStep === 1 ? 'bg-blue-400' :
                        tier.binStep === 10 ? 'bg-cyan-400' :
                        tier.binStep === 50 ? 'bg-purple-400' :
                        tier.binStep === 100 ? 'bg-orange-400' :
                        'bg-red-400'
                      }`} />
                      <span className="text-xs font-medium leading-none">{tier.label}</span>
                      <span className={`text-[10px] font-mono leading-none ${selectedTierIndex === i ? 'text-m-accent-hot/70' : 'text-m-text-tertiary'}`}>
                        {(tier.lpFeeBps / 100).toFixed(2)}%
                      </span>
                      <span className={`text-[10px] leading-none ${selectedTierIndex === i ? 'text-m-accent-hot/60' : 'text-m-text-tertiary'}`}>
                        {tier.rangeLabel}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="text-xs text-m-text-tertiary mt-1.5">
                  {selectedTier.description} &middot; Bin step: {selectedTier.binStep} bps
                </p>
              </div>

              {/* Active Bin ID — with price converter */}
              <div>
                <label className="block text-xs text-m-text-tertiary uppercase tracking-wider mb-2">
                  Starting Price
                </label>
                <div className="flex gap-2">
                  <div className="flex-1">
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="e.g. 85.00"
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (!isNaN(val) && val > 0 && selectedTier) {
                          const binStep = selectedTier.binStep;
                          // Convert human price to raw price accounting for decimal difference
                          // raw_price = human_price × 10^(decimalsY - decimalsX)
                          const decX = decimalsX ?? 9;
                          const decY = decimalsY ?? 6;
                          const rawPrice = val * Math.pow(10, decY - decX);
                          const binId = Math.round(Math.log(rawPrice) / Math.log(1 + binStep / 10000));
                          setActiveBinIdInput(String(binId));
                        }
                      }}
                      disabled={isCreating}
                      className="w-full glass-input rounded-xl px-3 py-2.5 text-sm font-mono text-m-text-primary placeholder:text-m-text-tertiary focus:outline-none disabled:opacity-40"
                    />
                    <p className="text-xs text-m-text-tertiary mt-1">
                      Price of 1 {mintXInput ? (TOKEN_SYMBOLS[mintXInput] || 'Token X') : 'Token X'} in {mintYInput ? (TOKEN_SYMBOLS[mintYInput] || 'Token Y') : 'Token Y'}
                    </p>
                  </div>
                  <div className="w-28">
                    <input
                      type="number"
                      placeholder="Bin ID"
                      value={activeBinIdInput}
                      onChange={(e) => setActiveBinIdInput(e.target.value)}
                      disabled={isCreating}
                      className="w-full glass-input rounded-xl px-3 py-2.5 text-sm font-mono text-m-text-secondary placeholder:text-m-text-tertiary focus:outline-none disabled:opacity-40"
                    />
                    <p className="text-xs text-m-text-tertiary mt-1">Bin ID</p>
                  </div>
                </div>
                {startingPrice !== null && (
                  <p className="text-xs mt-1.5">
                    <span className="text-m-accent">
                      {(() => {
                        // Convert raw bin price to human-readable price
                        // human_price = raw_price × 10^(decimalsX - decimalsY)
                        const decX = decimalsX ?? 9;
                        const decY = decimalsY ?? 6;
                        const humanPrice = startingPrice * Math.pow(10, decX - decY);
                        return `Exact price: ${formatPriceNumber(humanPrice)} ${mintYInput ? (TOKEN_SYMBOLS[mintYInput] || 'Y') : 'Y'} per ${mintXInput ? (TOKEN_SYMBOLS[mintXInput] || 'X') : 'X'}`;
                      })()}
                    </span>
                  </p>
                )}
              </div>

              {/* Error message */}
              {creationStep === 'error' && (
                <div className="rounded-lg bg-m-accent-danger/10 border border-m-accent-danger/20 px-4 py-3">
                  <p className="text-sm text-m-accent-danger font-mono break-all">
                    {errorMessage}
                  </p>
                </div>
              )}

              {/* Creation progress */}
              {isCreating && (
                <div className="flex items-center gap-3 rounded-lg bg-m-accent/10 border border-m-accent/20 px-4 py-3">
                  <Spinner size="sm" className="text-m-accent" />
                  <p className="text-sm text-m-accent">
                    {STEP_LABELS[creationStep]}
                  </p>
                </div>
              )}

              {/* Cost estimate */}
              <div className="px-3 py-2 rounded-lg bg-white/[0.02] border border-white/[0.06] text-[11px] text-m-text-tertiary space-y-1">
                <div className="flex justify-between">
                  <span>Pool account rent (refundable)</span>
                  <span className="font-mono">~0.043 SOL</span>
                </div>
                <div className="flex justify-between">
                  <span>BinArray initialization (one-time, shared)</span>
                  <span className="font-mono">~0.030 SOL</span>
                </div>
                <div className="flex justify-between">
                  <span>Auto-shift config tx</span>
                  <span className="font-mono">~0.000005 SOL</span>
                </div>
                <div className="flex justify-between text-m-text-secondary font-medium pt-1 border-t border-white/[0.04]">
                  <span>Est. creation cost</span>
                  <span className="font-mono">~0.073 SOL</span>
                </div>
              </div>

              {/* Create button */}
              <Button
                className="w-full"
                size="lg"
                disabled={!canCreate}
                loading={isCreating}
                onClick={handleCreate}
              >
                {creationStep === 'error' ? 'Retry' : 'Create Pool'}
              </Button>

              {creationStep === 'error' && (
                <button
                  onClick={() => {
                    setCreationStep('idle');
                    setErrorMessage('');
                  }}
                  className="w-full text-center text-xs text-m-text-tertiary hover:text-m-text-secondary transition-colors cursor-pointer"
                >
                  Reset and try again
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
