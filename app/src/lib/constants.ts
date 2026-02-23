/**
 * Application constants — SSG-safe (no @solana/web3.js imports at module scope).
 *
 * All PublicKey construction is deferred to runtime via getProgramId().
 */

export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL || 'https://api.mainnet-beta.solana.com';

export const PROGRAM_ID_STR =
  process.env.NEXT_PUBLIC_PROGRAM_ID ||
  'MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5';

export const NETWORK: 'mainnet-beta' | 'devnet' = RPC_URL.includes('mainnet')
  ? 'mainnet-beta'
  : 'devnet';

export const IS_MAINNET = NETWORK === 'mainnet-beta';

export const DEMO_POOL_ADDRESS =
  process.env.NEXT_PUBLIC_DEMO_POOL_ADDRESS || '';

/**
 * Seed pool addresses for pool discovery fallback.
 */
export const SEED_POOL_ADDRESSES: string[] = (() => {
  const seeds = (process.env.NEXT_PUBLIC_SEED_POOLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const demo = process.env.NEXT_PUBLIC_DEMO_POOL_ADDRESS || '';
  if (demo && !seeds.includes(demo)) {
    seeds.unshift(demo);
  }
  return seeds;
})();

/** Native SOL mint (Wrapped SOL). */
export const NATIVE_SOL_MINT = 'So11111111111111111111111111111111111111112';

/** Well-known token decimals for display price calculation without RPC. */
export const KNOWN_DECIMALS: Record<string, number> = {
  'So11111111111111111111111111111111111111112': 9,   // SOL
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v': 6, // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB': 6, // USDT
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN': 6,  // JUP
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263': 5, // BONK
  'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So': 9,  // MSOL
  'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn': 9, // JITOSOL
  'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn': 6, // PUMP (pump.fun native)
};

/**
 * Deprecated/hidden pools — excluded from the pools list.
 * These are pools created with incorrect parameters that should not be used.
 */
export const HIDDEN_POOLS: Set<string> = new Set([
  'J7bVBsCeBJmF4p7BQBqMNr6jU5RVNXPTdRyNtnD7h3Br', // SOL-USDC with wrong bin step (50 bps)
]);

export const POOL_POLL_MS = IS_MAINNET ? 15_000 : 5_000;
export const POSITION_POLL_MS = IS_MAINNET ? 30_000 : 10_000;
export const TOKEN_POLL_MS = IS_MAINNET ? 30_000 : 10_000;

/** Standard priority fee in microlamports — used across all transactions. */
export const PRIORITY_FEE_MICROLAMPORTS = 50_000;

/**
 * Token symbol registry. Maps mint address -> display symbol.
 */
export const TOKEN_SYMBOLS: Record<string, string> = {
  So11111111111111111111111111111111111111112: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'JUP',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'BONK',
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': 'RAY',
  KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS: 'KMNO',
  DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7: 'DRIFT',
  METAewgxyPbgwsseH8T16a39CQ5VyVxQvd8LUkPwRGv: 'MET',
  PnawXvzScwLJTprvAMs17QV8PEtUGopkCi38NwU56xi: 'PUMP',
  pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn: 'PUMP',
  '85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ': 'W',
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: 'PYTH',
  orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE: 'ORCA',
  MNDEFzGvMt87ueuHvVU9VcTqsAP5b3fTGPsHuuPA5ey: 'MNDE',
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: 'MSOL',
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: 'JITOSOL',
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
