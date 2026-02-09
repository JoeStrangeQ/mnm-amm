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
  accent: '#00E5FF',
  accentDim: '#00E5FF26',
  accentHot: '#00FFC8',
  accentWarn: '#FFB800',
  accentDanger: '#FF3D57',
  binActive: '#00E5FF',
  binAdjacent: '#00E5FF80',
  binDistant: '#00E5FF20',
  binEmpty: '#161B22',
} as const;
