import { PublicKey } from '@solana/web3.js';

export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL || 'https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea';

/** @deprecated Use RPC_URL. This alias exists only for backward compatibility. */
export const DEVNET_RPC_URL = RPC_URL;

export const NETWORK: 'mainnet-beta' | 'devnet' = RPC_URL.includes('mainnet')
  ? 'mainnet-beta'
  : 'devnet';

export const IS_MAINNET = NETWORK === 'mainnet-beta';

export const PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_PROGRAM_ID ||
    'MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5'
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
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'JUP',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'BONK',
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': 'RAY',
  KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS: 'KMNO',
  DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7: 'DRIFT',
  METAewgxyPbgwsseH8T16a39CQ5VyVxQvd8LUkPwRGv: 'MET',
  PnawXvzScwLJTprvAMs17QV8PEtUGopkCi38NwU56xi: 'PUMP',
  '85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ': 'W',
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: 'PYTH',
  orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE: 'ORCA',
  MNDEFzGvMt87ueuHvVU9VcTqsAP5b3fTGPsHuuPA5ey: 'MNDE',
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: 'MSOL',
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: 'JITOSOL',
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
