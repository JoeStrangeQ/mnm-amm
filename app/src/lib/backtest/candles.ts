// ---------------------------------------------------------------------------
// Candle Fetcher — browser fetch() replacement for Node https.get
// Same Binance pagination (1000/page, 150ms delay)
// ---------------------------------------------------------------------------

import type { Candle } from './types';

async function fetchKlines(
  symbol: string,
  interval: string,
  startTime: number,
  limit: number,
): Promise<any[]> {
  const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&startTime=${startTime}&limit=${limit}`;
  const res = await fetch(url);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Binance error (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  if (!Array.isArray(data)) {
    throw new Error(`Binance error: ${JSON.stringify(data).slice(0, 200)}`);
  }
  return data;
}

export async function fetchAllCandles(
  symbol: string,
  fetchDays: number,
  onProgress?: (fetched: number, estimatedTotal: number) => void,
  signal?: AbortSignal,
): Promise<Candle[]> {
  const totalHours = fetchDays * 24;
  const endTime = Date.now();
  const startTime = endTime - totalHours * 60 * 60 * 1000;

  const candles: Candle[] = [];
  let cursor = startTime;
  const pageSize = 1000;

  while (true) {
    if (signal?.aborted) throw new Error('Cancelled');

    const raw = await fetchKlines(symbol, '1h', cursor, pageSize);
    if (raw.length === 0) break;

    for (const k of raw) {
      candles.push({
        openTime: k[0],
        open: parseFloat(k[1]),
        high: parseFloat(k[2]),
        low: parseFloat(k[3]),
        close: parseFloat(k[4]),
        volume: parseFloat(k[7]),  // Quote asset volume
      });
    }

    cursor = raw[raw.length - 1][0] + 1;
    if (raw.length < pageSize) break;

    if (onProgress) {
      onProgress(candles.length, totalHours);
    }

    // Rate limit: 150ms between requests
    await new Promise((r) => setTimeout(r, 150));
  }

  return candles;
}
