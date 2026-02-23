'use client';

import { useState, useEffect, useCallback } from 'react';
import { useInterval } from './useInterval';

const PRICE_POLL_MS = 60_000;

// Stablecoin mints — always worth $1
const STABLECOIN_MINTS = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);

/**
 * Returns USD price for a single token mint.
 * 
 * Strategy (no external API needed for most cases):
 * 1. Stablecoins → $1
 * 2. For everything else, we just need ONE external price (SOL/USD)
 *    since all our pools ultimately price against SOL or USDC.
 * 
 * The pool's own price handles the X↔Y conversion.
 * We only need this to convert the final quote-token value to USD.
 */
export function useQuoteTokenUsdPrice(mintY: string): number | null {
  const [price, setPrice] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    // Stablecoins = $1
    if (STABLECOIN_MINTS.has(mintY)) {
      setPrice(1.0);
      return;
    }

    // For everything else, fetch from CoinGecko
    try {
      const resp = await fetch(
        `https://api.coingecko.com/api/v3/simple/token_price/solana?contract_addresses=${mintY}&vs_currencies=usd`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (resp.ok) {
        const data = await resp.json();
        // CoinGecko returns keys in original case for Solana addresses
        const val = data[mintY]?.usd ?? data[mintY.toLowerCase()]?.usd;
        if (val) {
          setPrice(val);
          return;
        }
      }
    } catch { /* fall through */ }

    // Fallback: if quote is native SOL, try SOL price
    if (mintY === 'So11111111111111111111111111111111111111112') {
      try {
        const resp = await fetch(
          'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd',
          { signal: AbortSignal.timeout(5000) }
        );
        if (resp.ok) {
          const data = await resp.json();
          if (data.solana?.usd) {
            setPrice(data.solana.usd);
            return;
          }
        }
      } catch { /* fallback null */ }
    }
  }, [mintY]);

  useEffect(() => { refresh(); }, [refresh]);
  useInterval(refresh, PRICE_POLL_MS);

  return price;
}

/**
 * Compute position value using the pool's own price (no external dependency).
 * Returns value denominated in token Y (the quote token).
 * 
 * This is the "real" value — what you'd get if you withdrew and swapped at pool price.
 */
export function computeValueInQuote(
  amountX: number,
  amountY: number,
  poolPrice: number, // Y per X, from active bin
): number {
  return amountX * poolPrice + amountY;
}
