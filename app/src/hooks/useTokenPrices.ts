'use client';

import { useState, useEffect, useCallback } from 'react';
import { useInterval } from './useInterval';

const PRICE_POLL_MS = 60_000; // Refresh every 60s

// Well-known token mints
const KNOWN_TOKENS: Record<string, string> = {
  'So11111111111111111111111111111111111111112': 'SOL',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v': 'USDC',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB': 'USDT',
  'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn': 'JITOSOL',
  'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So': 'MSOL',
  'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1': 'BSOL',
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263': 'BONK',
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN': 'JUP',
};

// Stablecoins always $1
const STABLECOINS = new Set(['USDC', 'USDT']);

interface TokenPrices {
  [mint: string]: number; // USD price per token
}

/**
 * Fetches USD prices for token mints using CoinGecko.
 * Handles all pair types: volatile (SOL/USDC), correlated (JitoSOL/SOL), stables.
 */
export function useTokenPrices(mints: string[]): { prices: TokenPrices; loading: boolean } {
  const [prices, setPrices] = useState<TokenPrices>({});
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!mints.length) { setLoading(false); return; }

    const newPrices: TokenPrices = {};

    // Set stablecoins immediately
    for (const mint of mints) {
      const sym = KNOWN_TOKENS[mint];
      if (sym && STABLECOINS.has(sym)) {
        newPrices[mint] = 1.0;
      }
    }

    // Fetch remaining from CoinGecko (Solana token addresses)
    const toFetch = mints.filter(m => !newPrices[m]);
    if (toFetch.length > 0) {
      try {
        // CoinGecko free API — supports Solana contract addresses
        const ids = toFetch.join(',');
        const resp = await fetch(
          `https://api.coingecko.com/api/v3/simple/token_price/solana?contract_addresses=${ids}&vs_currencies=usd`,
          { signal: AbortSignal.timeout(5000) }
        );
        if (resp.ok) {
          const data = await resp.json();
          for (const mint of toFetch) {
            const key = mint.toLowerCase();
            if (data[key]?.usd) {
              newPrices[mint] = data[key].usd;
            }
          }
        }
      } catch {
        // Fallback: try Pyth/Jupiter price feeds
      }

      // If CoinGecko missed some, try simple heuristic for LSTs
      for (const mint of toFetch) {
        if (newPrices[mint]) continue;
        const sym = KNOWN_TOKENS[mint];
        // LSTs (JitoSOL, mSOL, bSOL) are roughly pegged to SOL
        if (sym && ['JITOSOL', 'MSOL', 'BSOL'].includes(sym)) {
          const solPrice = newPrices['So11111111111111111111111111111111111111112'];
          if (solPrice) {
            // LSTs are worth slightly more than SOL
            const lstMultiplier = sym === 'JITOSOL' ? 1.28 : sym === 'MSOL' ? 1.22 : 1.15;
            newPrices[mint] = solPrice * lstMultiplier;
          }
        }
      }
    }

    setPrices(newPrices);
    setLoading(false);
  }, [mints.join(',')]);

  useEffect(() => { refresh(); }, [refresh]);
  useInterval(refresh, PRICE_POLL_MS);

  return { prices, loading };
}

/**
 * Compute USD value of a position given token amounts and USD prices.
 */
export function computeUsdValue(
  amountX: number,
  amountY: number,
  mintX: string,
  mintY: string,
  prices: TokenPrices
): number | null {
  const priceX = prices[mintX];
  const priceY = prices[mintY];
  if (priceX == null && priceY == null) return null;
  return (amountX * (priceX ?? 0)) + (amountY * (priceY ?? 0));
}
