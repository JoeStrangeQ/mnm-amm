import { PublicKey } from '@solana/web3.js';
import { getPoolAddress } from '@sdk/pda';
import { PROGRAM_ID_STR } from './constants';

/**
 * Fee tier preset for pool creation and discovery.
 */
export interface FeeTier {
  label: string;
  binStep: number;
  lpFeeBps: number;
  protocolFeeBps: number;
  description: string;
  /** Approximate price range covered by 64 bins */
  rangeLabel: string;
}

export const FEE_TIERS: FeeTier[] = [
  {
    label: 'Stable',
    binStep: 1,
    lpFeeBps: 1,
    protocolFeeBps: 1,
    description: 'Stablecoins & pegged assets',
    rangeLabel: '~0.64%',
  },
  {
    label: 'Narrow',
    binStep: 10,
    lpFeeBps: 10,
    protocolFeeBps: 5,
    description: 'Tight range, high volume',
    rangeLabel: '~6.6%',
  },
  {
    label: 'Standard',
    binStep: 25,
    lpFeeBps: 20,
    protocolFeeBps: 8,
    description: 'Major pairs (SOL-USDC)',
    rangeLabel: '~17%',
  },
  {
    label: 'Wide Standard',
    binStep: 50,
    lpFeeBps: 30,
    protocolFeeBps: 10,
    description: 'Most volatile pairs',
    rangeLabel: '~37%',
  },
  {
    label: 'Wide',
    binStep: 100,
    lpFeeBps: 50,
    protocolFeeBps: 20,
    description: 'High volatility, lazy LP',
    rangeLabel: '~88%',
  },
  {
    label: 'Ultra Wide',
    binStep: 200,
    lpFeeBps: 80,
    protocolFeeBps: 30,
    description: 'Maximum range coverage',
    rangeLabel: '~3.5x',
  },
];

/**
 * Derive the pool address for a given token pair and fee tier.
 * Pool PDA: [b"pool", mintX, mintY, binStep (u16 LE)]
 */
export function getPoolAddressForTier(
  mintX: PublicKey,
  mintY: PublicKey,
  binStep: number
): PublicKey {
  const [pool] = getPoolAddress(mintX, mintY, binStep, new PublicKey(PROGRAM_ID_STR));
  return pool;
}

/**
 * Get the fee tier preset for a given bin step, or null if custom.
 */
export function getFeeTierByBinStep(binStep: number): FeeTier | null {
  return FEE_TIERS.find((t) => t.binStep === binStep) ?? null;
}

/**
 * Format a bin step as a human-readable fee label.
 */
export function formatBinStep(binStep: number): string {
  const tier = getFeeTierByBinStep(binStep);
  if (tier) return `${tier.label} (${(tier.lpFeeBps / 100).toFixed(2)}%)`;
  return `${binStep} bps (${(binStep / 100).toFixed(2)}%)`;
}
