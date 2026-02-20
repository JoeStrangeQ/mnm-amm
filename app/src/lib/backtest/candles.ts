// ---------------------------------------------------------------------------
// Candle Fetcher — CoinGecko Free API (no geo-restrictions)
// Uses /coins/{id}/market_chart/range for hourly OHLC data
// ---------------------------------------------------------------------------

import type { Candle } from './types';

// Proxied through /api/candles to avoid CORS/geo issues in browser
// CoinGecko market_chart returns granularity based on range:
//   1-2 days  → 5-min or hourly
//   2-90 days → hourly
//   90+ days  → daily
// For backtesting we want hourly, so we paginate in 90-day chunks.

const MS_PER_DAY = 86_400_000;
const CHUNK_DAYS = 89; // stay under 90 to get hourly data

async function fetchChunk(
  coinId: string,
  vsCurrency: string,
  fromMs: number,
  toMs: number,
  signal?: AbortSignal,
): Promise<Candle[]> {
  const fromSec = Math.floor(fromMs / 1000);
  const toSec = Math.floor(toMs / 1000);
  const origin = typeof self !== 'undefined' && self.location ? self.location.origin : '';
  const url = `${origin}/api/candles?coinId=${coinId}&vsCurrency=${vsCurrency}&from=${fromSec}&to=${toSec}`;
  
  const res = await fetch(url, { signal });
  if (res.status === 429) {
    // Rate limited — wait and retry once
    await new Promise((r) => setTimeout(r, 65_000));
    const retry = await fetch(url, { signal });
    if (!retry.ok) {
      const text = await retry.text();
      throw new Error(`Rate limited (${retry.status}): ${text.slice(0, 200)}`);
    }
    return parseMarketChart(await retry.json());
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Candle fetch error (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  if (data.error) {
    throw new Error(data.error);
  }
  return parseMarketChart(data);
}

function parseMarketChart(data: any): Candle[] {
  // CoinGecko market_chart returns:
  //   { prices: [[ts, price], ...], total_volumes: [[ts, vol], ...] }
  const prices: [number, number][] = data.prices || [];
  const totalVolumes: [number, number][] = data.total_volumes || [];
  if (prices.length === 0) return [];

  // Build volume lookup by hour
  const volumeByHour = new Map<number, number[]>();
  for (const [ts, vol] of totalVolumes) {
    const hourKey = Math.floor(ts / 3_600_000) * 3_600_000;
    let bucket = volumeByHour.get(hourKey);
    if (!bucket) {
      bucket = [];
      volumeByHour.set(hourKey, bucket);
    }
    bucket.push(vol);
  }

  // Group prices by hour
  const hourBuckets = new Map<number, number[]>();
  for (const [ts, price] of prices) {
    const hourKey = Math.floor(ts / 3_600_000) * 3_600_000;
    let bucket = hourBuckets.get(hourKey);
    if (!bucket) {
      bucket = [];
      hourBuckets.set(hourKey, bucket);
    }
    bucket.push(price);
  }

  const candles: Candle[] = [];
  const sortedKeys = Array.from(hourBuckets.keys()).sort((a, b) => a - b);
  
  for (const hourKey of sortedKeys) {
    const priceBucket = hourBuckets.get(hourKey)!;
    const volBucket = volumeByHour.get(hourKey);
    // CoinGecko total_volumes are 24h rolling totals, not per-candle.
    // Divide by 24 to approximate hourly volume.
    const avgVol = volBucket && volBucket.length > 0
      ? (volBucket.reduce((a, b) => a + b, 0) / volBucket.length) / 24
      : 0;

    candles.push({
      openTime: hourKey,
      open: priceBucket[0],
      high: Math.max(...priceBucket),
      low: Math.min(...priceBucket),
      close: priceBucket[priceBucket.length - 1],
      volume: avgVol,
    });
  }

  return candles;
}

export async function fetchAllCandles(
  symbol: string, // CoinGecko coin ID (e.g. 'solana')
  fetchDays: number,
  onProgress?: (fetched: number, estimatedTotal: number) => void,
  signal?: AbortSignal,
  quoteCurrency: string = 'usd',
): Promise<Candle[]> {
  // CoinGecko free tier: max 365 days of historical data
  const cappedDays = Math.min(fetchDays, 365);
  const endMs = Date.now();
  const startMs = endMs - cappedDays * MS_PER_DAY;
  const totalHours = cappedDays * 24;

  const allCandles: Candle[] = [];
  let cursor = startMs;
  let chunkIndex = 0;
  const totalChunks = Math.ceil(fetchDays / CHUNK_DAYS);

  while (cursor < endMs) {
    if (signal?.aborted) throw new Error('Cancelled');

    const chunkEnd = Math.min(cursor + CHUNK_DAYS * MS_PER_DAY, endMs);
    const chunk = await fetchChunk(symbol, quoteCurrency, cursor, chunkEnd, signal);
    allCandles.push(...chunk);

    cursor = chunkEnd;
    chunkIndex++;

    if (onProgress) {
      onProgress(allCandles.length, totalHours);
    }

    // Rate limit: 2.5s between requests (free tier: 30/min)
    if (cursor < endMs) {
      await new Promise((r) => setTimeout(r, 2500));
    }
  }

  // Deduplicate by openTime (chunks may overlap at boundaries)
  const seen = new Set<number>();
  const deduped: Candle[] = [];
  for (const c of allCandles) {
    if (!seen.has(c.openTime)) {
      seen.add(c.openTime);
      deduped.push(c);
    }
  }

  return deduped.sort((a, b) => a.openTime - b.openTime);
}
