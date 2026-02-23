'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import { TOKEN_SYMBOLS } from '@/lib/constants';

// Runtime cache for dynamically resolved token metadata
const dynamicTokenCache: Record<string, { symbol: string; logoURI?: string } | null> = {};

async function fetchTokenMeta(mint: string): Promise<{ symbol: string; logoURI?: string } | null> {
  if (dynamicTokenCache[mint] !== undefined) return dynamicTokenCache[mint];
  try {
    const res = await fetch(`https://tokens.jup.ag/token/${mint}`);
    if (!res.ok) { dynamicTokenCache[mint] = null; return null; }
    const data = await res.json();
    const meta = { symbol: data.symbol || mint.slice(0, 6), logoURI: data.logoURI || undefined };
    dynamicTokenCache[mint] = meta;
    return meta;
  } catch {
    dynamicTokenCache[mint] = null;
    return null;
  }
}

const TOKEN_LOGOS: Record<string, { local?: string; cdn?: string }> = {
  SOL: { local: '/tokens/sol.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/So11111111111111111111111111111111111111112/logo.png' },
  USDC: { local: '/tokens/usdc.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/logo.png' },
  USDT: { local: '/tokens/usdt.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB/logo.png' },
  JUP: { local: '/tokens/jup.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN/logo.png' },
  BONK: { local: '/tokens/bonk.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263/logo.png' },
  RAY: { local: '/tokens/ray.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R/logo.png' },
  KMNO: { local: '/tokens/kmno.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS/logo.png' },
  DRIFT: { local: '/tokens/drift.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7/logo.png' },
  MET: { local: '/tokens/met.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/METAewgxyPbgwsseH8T16a39CQ5VyVxQvd8LUkPwRGv/logo.png' },
  PUMP: { local: '/tokens/pump.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/PnawXvzScwLJTprvAMs17QV8PEtUGopkCi38NwU56xi/logo.png' },
  W: { local: '/tokens/w.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ/logo.png' },
  PYTH: { local: '/tokens/pyth.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3/logo.png' },
  ORCA: { local: '/tokens/orca.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE/logo.png' },
  MNDE: { local: '/tokens/mnde.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/MNDEFzGvMt87ueuHvVU9VcTqsAP5b3fTGPsHuuPA5ey/logo.png' },
  MSOL: { local: '/tokens/msol.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So/logo.png' },
  JITOSOL: { local: '/tokens/jitosol.png', cdn: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn/logo.png' },
};

export const TOKEN_COLORS: Record<string, [string, string]> = {
  SOL:     ['#9945FF', '#14F195'],
  USDC:    ['#2775CA', '#3B9BED'],
  USDT:    ['#26A17B', '#50C878'],
  JUP:     ['#5DCCB0', '#2A9FE5'],
  BONK:    ['#F7931A', '#FFC107'],
  RAY:     ['#8B5CF6', '#6D28D9'],
  KMNO:    ['#1E40AF', '#3B82F6'],
  DRIFT:   ['#E847A0', '#B91C82'],
  MET:     ['#FF6B35', '#FFD700'],
  PUMP:    ['#00E676', '#76FF03'],
  W:       ['#FFFFFF', '#C0C0C0'],
  PYTH:    ['#6B3FA0', '#E6DAFE'],
  ORCA:    ['#FFD700', '#FF8C00'],
  MNDE:    ['#6CDFB5', '#2AA68B'],
  MSOL:    ['#9DC5AC', '#5F9E7E'],
  JITOSOL: ['#8FE3C0', '#2DD4A8'],
};

export const DEFAULT_GRADIENT: [string, string] = ['#A866DD', '#B6D162'];

interface TokenLogoProps {
  mint?: string;
  symbol: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export function TokenLogo({ mint, symbol, size = 'md', className = '' }: TokenLogoProps) {
  const [imgError, setImgError] = useState(0); // 0 = try local, 1 = try CDN, 2 = try dynamic, 3 = fallback
  const [dynamicMeta, setDynamicMeta] = useState<{ symbol: string; logoURI?: string } | null>(null);

  const dims = { sm: 24, md: 32, lg: 40, xl: 48 };
  const px = dims[size];
  
  // Resolve symbol from mint address if available, otherwise use provided symbol
  const staticSymbol = mint ? TOKEN_SYMBOLS[mint] || '' : '';
  const resolvedSymbol = staticSymbol || dynamicMeta?.symbol || symbol;
  const upper = resolvedSymbol.toUpperCase();
  const logo = TOKEN_LOGOS[upper];
  const [c1, c2] = TOKEN_COLORS[upper] || DEFAULT_GRADIENT;

  // Fetch dynamic metadata for unknown tokens
  useEffect(() => {
    if (mint && !staticSymbol && !dynamicMeta) {
      fetchTokenMeta(mint).then(setDynamicMeta);
    }
  }, [mint, staticSymbol, dynamicMeta]);

  // Determine image src based on error state
  const imgSrc = imgError === 0 && logo?.local
    ? logo.local
    : imgError <= 1 && logo?.cdn
      ? logo.cdn
      : imgError <= 2 && dynamicMeta?.logoURI
        ? dynamicMeta.logoURI
        : null;

  if (imgSrc) {
    return (
      <div
        className={`relative rounded-full overflow-hidden flex-shrink-0 ${className}`}
        style={{ width: px, height: px }}
      >
        <Image
          src={imgSrc}
          alt={resolvedSymbol}
          width={px}
          height={px}
          className="rounded-full object-cover"
          onError={() => setImgError(prev => prev + 1)}
          unoptimized
        />
      </div>
    );
  }

  // Gradient fallback
  return (
    <div
      className={`relative rounded-full flex items-center justify-center flex-shrink-0 shadow-inner ${className}`}
      style={{
        width: px,
        height: px,
        background: `linear-gradient(135deg, ${c1}, ${c2})`,
        boxShadow: `0 0 ${px / 3}px ${c1}40`,
      }}
    >
      <span
        className="font-mono font-bold text-white/90"
        style={{ fontSize: px * 0.35 }}
      >
        {resolvedSymbol.slice(0, 2).toUpperCase()}
      </span>
    </div>
  );
}
