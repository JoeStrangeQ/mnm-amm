'use client';

import { useState, useEffect } from 'react';
import { TOKEN_SYMBOLS } from '@/lib/constants';

interface TokenMeta {
  symbol: string;
  name?: string;
  logoURI?: string;
  decimals?: number;
}

const cache: Record<string, TokenMeta | null> = {};

async function fetchMeta(mint: string): Promise<TokenMeta | null> {
  if (cache[mint] !== undefined) return cache[mint];
  
  // Try Jupiter first
  try {
    const res = await fetch(`https://tokens.jup.ag/token/${mint}`);
    if (res.ok) {
      const d = await res.json();
      if (d.symbol) {
        const meta: TokenMeta = {
          symbol: d.symbol,
          name: d.name,
          logoURI: d.logoURI,
          decimals: d.decimals,
        };
        cache[mint] = meta;
        return meta;
      }
    }
  } catch { /* fall through */ }

  // Try Solana FM as fallback
  try {
    const res = await fetch(`https://api.solana.fm/v1/tokens/${mint}`);
    if (res.ok) {
      const d = await res.json();
      const tok = d?.token;
      if (tok?.symbol) {
        const meta: TokenMeta = {
          symbol: tok.symbol,
          name: tok.name,
          logoURI: tok.logoURI || tok.image,
          decimals: tok.decimals,
        };
        cache[mint] = meta;
        return meta;
      }
    }
  } catch { /* fall through */ }

  cache[mint] = null;
  return null;
}

/**
 * Resolve token symbol + logo for a mint. Uses static registry first, then Jupiter API.
 */
export function useTokenMeta(mint: string | undefined): { symbol: string; logoURI?: string; loading: boolean } {
  const staticSymbol = mint ? TOKEN_SYMBOLS[mint] : undefined;
  const [meta, setMeta] = useState<TokenMeta | null>(
    mint && cache[mint] !== undefined ? cache[mint] : null
  );
  const [loading, setLoading] = useState(!staticSymbol && !!mint);

  useEffect(() => {
    if (!mint || staticSymbol) return;
    let cancelled = false;
    fetchMeta(mint).then((m) => {
      if (!cancelled) {
        setMeta(m);
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [mint, staticSymbol]);

  if (staticSymbol) return { symbol: staticSymbol, loading: false };
  if (meta) return { symbol: meta.symbol, logoURI: meta.logoURI, loading: false };
  return { symbol: mint ? `${mint.slice(0, 4)}...${mint.slice(-4)}` : '???', loading };
}
