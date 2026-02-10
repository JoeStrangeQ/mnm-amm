/**
 * Standard fee tier presets for MnM pools.
 * Each preset defines a bin step and recommended LP fee.
 */
export interface FeeTierPreset {
  /** Human-readable label */
  label: string;
  /** Bin step in basis points */
  binStep: number;
  /** Recommended LP fee in basis points */
  lpFeeBps: number;
  /** Recommended protocol fee in basis points */
  protocolFeeBps: number;
  /** Description of ideal use case */
  description: string;
  /** Approximate price range with 64 bins */
  priceRange64Bins: string;
}

export const FEE_TIER_PRESETS: FeeTierPreset[] = [
  {
    label: 'Stable',
    binStep: 1,
    lpFeeBps: 1,
    protocolFeeBps: 1,
    description: 'Stablecoins and pegged assets',
    priceRange64Bins: '~0.64%',
  },
  {
    label: 'Narrow',
    binStep: 10,
    lpFeeBps: 10,
    protocolFeeBps: 5,
    description: 'Tight range, high volume pairs',
    priceRange64Bins: '~6.6%',
  },
  {
    label: 'Standard',
    binStep: 50,
    lpFeeBps: 30,
    protocolFeeBps: 10,
    description: 'Most volatile pairs',
    priceRange64Bins: '~37%',
  },
  {
    label: 'Wide',
    binStep: 100,
    lpFeeBps: 50,
    protocolFeeBps: 20,
    description: 'High volatility, lazy LP',
    priceRange64Bins: '~88%',
  },
  {
    label: 'Ultra Wide',
    binStep: 200,
    lpFeeBps: 80,
    protocolFeeBps: 30,
    description: 'Maximum range coverage',
    priceRange64Bins: '~3.5x',
  },
];
