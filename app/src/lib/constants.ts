import { PublicKey } from '@solana/web3.js';

export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL || 'https://api.devnet.solana.com';

/** @deprecated Use RPC_URL instead */
export const DEVNET_RPC_URL = RPC_URL;

export const NETWORK: 'mainnet-beta' | 'devnet' = RPC_URL.includes('mainnet')
  ? 'mainnet-beta'
  : 'devnet';

export const IS_MAINNET = NETWORK === 'mainnet-beta';

export const PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_PROGRAM_ID ||
    'AZT6LbAaaGMZsr7WXVGey5NuNskZzqjuzp66S5fFfdMo'
);

export const DEMO_POOL_ADDRESS =
  process.env.NEXT_PUBLIC_DEMO_POOL_ADDRESS || '';

/**
 * Seed pool addresses for pool discovery fallback.
 * When getProgramAccounts is unavailable (e.g. public RPC limits),
 * the app fetches these addresses directly.
 *
 * Populated from NEXT_PUBLIC_SEED_POOLS (comma-separated base58 addresses)
 * and NEXT_PUBLIC_DEMO_POOL_ADDRESS (for backward compatibility).
 */
export const SEED_POOL_ADDRESSES: string[] = (() => {
  const seeds = (process.env.NEXT_PUBLIC_SEED_POOLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  // Include DEMO_POOL_ADDRESS for backward compatibility if not already listed
  const demo = process.env.NEXT_PUBLIC_DEMO_POOL_ADDRESS || '';
  if (demo && !seeds.includes(demo)) {
    seeds.unshift(demo);
  }
  return seeds;
})();

export const POOL_POLL_MS = IS_MAINNET ? 15_000 : 5_000;
export const POSITION_POLL_MS = IS_MAINNET ? 30_000 : 10_000;
export const TOKEN_POLL_MS = IS_MAINNET ? 30_000 : 10_000;

/**
 * Token symbol registry. Maps mint address -> display symbol.
 * Well-known tokens + custom labels from NEXT_PUBLIC_TOKEN_SYMBOLS env var.
 */
export const TOKEN_SYMBOLS: Record<string, string> = {
  // Well-known mainnet tokens
  So11111111111111111111111111111111111111112: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  // Custom labels from env
  ...JSON.parse(process.env.NEXT_PUBLIC_TOKEN_SYMBOLS || '{}'),
};

export const COLORS = {
  void: '#06080C',
  surface: '#0D1117',
  surfaceRaised: '#161B22',
  border: '#21262D',
  borderActive: '#30363D',
  textPrimary: '#E6EDF3',
  textSecondary: '#8B949E',
  textTertiary: '#484F58',
  accent: '#A866DD',
  accentDim: '#A866DD26',
  accentHot: '#B6D162',
  accentWarn: '#FFB800',
  accentDanger: '#FF3D57',
  binActive: '#A866DD',
  binAdjacent: '#A866DD80',
  binDistant: '#A866DD20',
  binEmpty: '#161B22',
} as const;
