// ---------------------------------------------------------------------------
// Backtest Engine — Pure computation, browser-compatible
// ---------------------------------------------------------------------------

import type {
  Candle,
  MarketRegime,
  WindowResult,
  HorizonSummary,
  BacktestConfig,
} from './types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const HORIZONS: Array<{ label: string; hours: number; stepHours: number }> = [
  { label: '1 Month',  hours: 30 * 24,   stepHours: 24 },
  { label: '3 Months', hours: 90 * 24,   stepHours: 72 },
  { label: '6 Months', hours: 180 * 24,  stepHours: 168 },
  { label: '1 Year',   hours: 365 * 24,  stepHours: 168 },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function gaussian(x: number, center: number, sigma: number): number {
  const d = x - center;
  return Math.exp(-(d * d) / (2 * sigma * sigma));
}

export function priceToBinId(price: number, binStep: number, refPrice: number, refBinId: number): number {
  const step = 1 + binStep / 10_000;
  return Math.round(refBinId + Math.log(price / refPrice) / Math.log(step));
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function median(arr: number[]): number {
  const s = [...arr].sort((a, b) => a - b);
  return percentile(s, 50);
}

export function classifyRegime(candles: Candle[]): MarketRegime {
  const first = candles[0].close;
  const last = candles[candles.length - 1].close;
  const change = (last - first) / first;

  let sumSqReturns = 0;
  for (let i = 1; i < candles.length; i++) {
    const logReturn = Math.log(candles[i].close / candles[i - 1].close);
    sumSqReturns += logReturn * logReturn;
  }
  const hourlyVol = Math.sqrt(sumSqReturns / candles.length);
  const annualizedVol = hourlyVol * Math.sqrt(8760);

  if (annualizedVol > 1.2) return 'volatile';
  if (change > 0.15) return 'uptrend';
  if (change < -0.15) return 'downtrend';
  return 'sideways';
}

// ---------------------------------------------------------------------------
// Bin Weights
// ---------------------------------------------------------------------------

export function createBinWeights(config: BacktestConfig): number[] {
  const center = config.numBins / 2;
  const weights: number[] = [];
  let sum = 0;
  for (let i = 0; i < config.numBins; i++) {
    const w = gaussian(i, center, config.sigma);
    weights.push(w);
    sum += w;
  }
  return weights.map((w) => w / sum);
}

// ---------------------------------------------------------------------------
// IL Computation
// ---------------------------------------------------------------------------

export function computeILFactor(
  currentPrice: number,
  initialPrice: number,
  centerBinId: number,
  config: BacktestConfig,
  binWeights: number[],
): number {
  const step = 1 + config.binStep / 10_000;
  const halfBins = config.numBins / 2;
  const lowerBinId = centerBinId - halfBins;

  const initialSol = (config.initialDeposit * 0.5) / initialPrice;
  const initialUsdc = config.initialDeposit * 0.5;
  const holdValue = initialSol * currentPrice + initialUsdc;

  let lpValue = 0;
  for (let i = 0; i < config.numBins; i++) {
    const binId = lowerBinId + i;
    const binPrice = initialPrice * Math.pow(step, binId - centerBinId);
    const binDeposit = config.initialDeposit * binWeights[i];

    if (currentPrice >= binPrice * step) {
      lpValue += binDeposit;
    } else if (currentPrice <= binPrice / step) {
      lpValue += (binDeposit / binPrice) * currentPrice;
    } else {
      const frac = (currentPrice - binPrice / step) / (binPrice * step - binPrice / step);
      lpValue += binDeposit * frac + ((binDeposit * (1 - frac)) / binPrice) * currentPrice;
    }
  }

  return (lpValue / holdValue) - 1;
}

// ---------------------------------------------------------------------------
// Single Window Simulation — 3 strategies: MnM, DLMM+Rebal, CLMM
// ---------------------------------------------------------------------------

export function simulateWindow(
  candles: Candle[],
  config: BacktestConfig,
  binWeights: number[],
  poolShareOverride?: number,
): WindowResult {
  const poolShare = poolShareOverride ?? config.poolShare;
  const startPrice = candles[0].close;
  const endPrice = candles[candles.length - 1].close;
  const refBinId = 0;

  const holdSol = (config.initialDeposit * 0.5) / startPrice;
  const holdUsdc = config.initialDeposit * 0.5;
  const halfBins = config.numBins / 2;

  // ── MnM (auto-shift on every trade, zero cost) ──
  // MnM shifts happen atomically during swaps — effectively continuous.
  // We model this by shifting every candle (every hour) with zero cost.
  let mnmCenter = refBinId;
  let mnmLower = mnmCenter - halfBins;
  let mnmUpper = mnmCenter + halfBins - 1;
  let mnmFees = 0;
  let mnmHoursInRange = 0;
  let mnmShiftCount = 0;
  let mnmRebalanceCost = 0;
  let mnmInitialPrice = startPrice;
  // MnM checks every candle (1h) — shifts are free and automatic
  const mnmCheckInterval = 1;

  // ── DLMM + manual rebalancing ──
  // Manual DLMM users must monitor, withdraw, swap, re-deposit.
  // Realistic: check every ~8h (2-3× per day), pay friction each time.
  let dlmmCenter = refBinId;
  let dlmmLower = dlmmCenter - halfBins;
  let dlmmUpper = dlmmCenter + halfBins - 1;
  let dlmmFees = 0;
  let dlmmHoursInRange = 0;
  let dlmmRebalCount = 0;
  let dlmmRebalCost = 0;
  let dlmmInitialPrice = startPrice;
  const dlmmRebalCostBps = config.rebalanceCostBps > 0 ? config.rebalanceCostBps * 2 : 50;
  // Manual monitoring: check every 8h (realistic for active LP managers)
  const dlmmCheckInterval = config.shiftIntervalHours * 2;

  // ── CLMM (Orca/Uni v3 — tighter range, manual repositioning) ──
  // CLMM has tighter range = goes out of range faster.
  // NO concentration fee bonus — on real CLMMs everyone concentrates,
  // so the fee advantage is competed away. Your pool share is your share.
  // Higher friction: close position + swap + open new position.
  // Slower monitoring: check every ~12h.
  const clmmHalfBins = Math.max(Math.floor(halfBins / 2), 2);
  let clmmCenter = refBinId;
  let clmmLower = clmmCenter - clmmHalfBins;
  let clmmUpper = clmmCenter + clmmHalfBins - 1;
  let clmmFees = 0;
  let clmmHoursInRange = 0;
  let clmmRebalCount = 0;
  let clmmRebalCost = 0;
  let clmmInitialPrice = startPrice;
  // CLMM rebalance is more expensive: close + swap + reopen
  const clmmRebalCostBps = dlmmRebalCostBps * 1.5;
  // CLMM users check every ~12h
  const clmmCheckInterval = config.shiftIntervalHours * 3;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const price = c.close;
    const highBin = priceToBinId(c.high, config.binStep, startPrice, refBinId);
    const lowBin = priceToBinId(c.low, config.binStep, startPrice, refBinId);
    const closeBin = priceToBinId(price, config.binStep, startPrice, refBinId);

    // MnM fee accrual
    {
      const inRange = closeBin >= mnmLower && closeBin <= mnmUpper &&
        !(highBin > mnmUpper && lowBin < mnmLower);
      if (inRange) {
        mnmHoursInRange++;
        const dexVolume = c.volume / config.dexVolumeDiscount;
        // Cap compounding at 3× original position
        const mnmCompound = Math.min(1 + mnmFees / config.initialDeposit, 3);
        const effectiveShare = config.compound
          ? poolShare * mnmCompound
          : poolShare;
        mnmFees += dexVolume * effectiveShare * config.feeBps / 10_000;
      }
    }

    // DLMM fee accrual
    {
      const inRange = closeBin >= dlmmLower && closeBin <= dlmmUpper &&
        !(highBin > dlmmUpper && lowBin < dlmmLower);
      if (inRange) {
        dlmmHoursInRange++;
        const dexVolume = c.volume / config.dexVolumeDiscount;
        const dlmmCompound = Math.min(1 + dlmmFees / config.initialDeposit, 3);
        const effectiveShare = config.compound
          ? poolShare * dlmmCompound
          : poolShare;
        dlmmFees += dexVolume * effectiveShare * config.feeBps / 10_000;
      }

      // DLMM rebalance check — manual, every ~8h
      if (i > 0 && i % dlmmCheckInterval === 0) {
        const drift = Math.abs(closeBin - dlmmCenter);
        if (drift > config.shiftThresholdBins) {
          dlmmCenter = closeBin;
          dlmmLower = dlmmCenter - halfBins;
          dlmmUpper = dlmmCenter + halfBins - 1;
          const holdEquiv = holdSol * price + holdUsdc;
          const ilFactor = computeILFactor(price, dlmmInitialPrice, dlmmCenter, config, binWeights);
          const currentVal = Math.max(0, holdEquiv * (1 + ilFactor) + dlmmFees);
          const cost = currentVal * dlmmRebalCostBps / 10_000;
          dlmmRebalCost += cost;
          dlmmFees -= cost;
          dlmmRebalCount++;
          dlmmInitialPrice = price;
        }
      }
    }

    // CLMM fee accrual
    {
      const inRange = closeBin >= clmmLower && closeBin <= clmmUpper;
      if (inRange) {
        clmmHoursInRange++;
        const dexVolume = c.volume / config.dexVolumeDiscount;
        const clmmCompound = Math.min(1 + clmmFees / config.initialDeposit, 3);
        // No concentration bonus — on real CLMMs all LPs concentrate,
        // so fee share is proportional to your capital, not your range width
        const effectiveShare = config.compound
          ? poolShare * clmmCompound
          : poolShare;
        clmmFees += dexVolume * effectiveShare * config.feeBps / 10_000;
      }

      const clmmThreshold = Math.max(1, Math.floor(config.shiftThresholdBins / 2));
      if (i > 0 && i % clmmCheckInterval === 0) {
        const drift = Math.abs(closeBin - clmmCenter);
        if (drift > clmmThreshold) {
          clmmCenter = closeBin;
          clmmLower = clmmCenter - clmmHalfBins;
          clmmUpper = clmmCenter + clmmHalfBins - 1;
          const holdEquiv = holdSol * price + holdUsdc;
          const clmmCfg = { ...config, numBins: clmmHalfBins * 2 };
          const clmmWts = createBinWeights(clmmCfg);
          const ilFactor = computeILFactor(price, clmmInitialPrice, clmmCenter, clmmCfg, clmmWts);
          const currentVal = Math.max(0, holdEquiv * (1 + ilFactor) + clmmFees);
          const cost = currentVal * clmmRebalCostBps / 10_000;
          clmmRebalCost += cost;
          clmmFees -= cost;
          clmmRebalCount++;
          clmmInitialPrice = price;
        }
      }
    }

    // MnM shift check — every candle, zero cost (on-chain atomic shift)
    if (i > 0 && i % mnmCheckInterval === 0) {
      const drift = Math.abs(closeBin - mnmCenter);
      if (drift > 0) {  // MnM shifts on ANY drift (it's free)
        mnmCenter = closeBin;
        mnmLower = mnmCenter - halfBins;
        mnmUpper = mnmCenter + halfBins - 1;
        const holdEquiv = holdSol * price + holdUsdc;
        const ilFactor = computeILFactor(price, mnmInitialPrice, mnmCenter, config, binWeights);
        const currentVal = holdEquiv * (1 + ilFactor) + mnmFees;
        const cost = Math.max(0, currentVal) * config.rebalanceCostBps / 10_000;
        mnmRebalanceCost += cost;
        mnmFees -= cost;
        mnmShiftCount++;
        mnmInitialPrice = price;
      }
    }
  }

  const holdValue = holdSol * endPrice + holdUsdc;
  const holdReturn = ((holdValue - config.initialDeposit) / config.initialDeposit) * 100;

  // MnM final
  const mnmILFactor = computeILFactor(endPrice, mnmInitialPrice, mnmCenter, config, binWeights);
  const mnmBase = holdValue * (1 + mnmILFactor);
  const mnmValue = mnmBase + mnmFees;
  const mnmReturn = ((mnmValue - config.initialDeposit) / config.initialDeposit) * 100;
  const mnmIL = holdValue * mnmILFactor;

  // DLMM final
  const dlmmILFactor = computeILFactor(endPrice, dlmmInitialPrice, dlmmCenter, config, binWeights);
  const dlmmBase = holdValue * (1 + dlmmILFactor);
  const dlmmValue = dlmmBase + dlmmFees;
  const dlmmReturn = ((dlmmValue - config.initialDeposit) / config.initialDeposit) * 100;
  const dlmmIL = holdValue * dlmmILFactor;

  // CLMM final
  const clmmConfig = { ...config, numBins: clmmHalfBins * 2 };
  const clmmWeights = createBinWeights(clmmConfig);
  const clmmILFactor = computeILFactor(endPrice, clmmInitialPrice, clmmCenter, clmmConfig, clmmWeights);
  const clmmBase = holdValue * (1 + clmmILFactor);
  const clmmValue = clmmBase + clmmFees;
  const clmmReturn = ((clmmValue - config.initialDeposit) / config.initialDeposit) * 100;
  const clmmIL = holdValue * clmmILFactor;

  const totalHours = candles.length;

  return {
    horizon: '',
    startDate: new Date(candles[0].openTime).toISOString().slice(0, 10),
    endDate: new Date(candles[candles.length - 1].openTime).toISOString().slice(0, 10),
    startPrice,
    endPrice,
    priceChange: ((endPrice - startPrice) / startPrice) * 100,
    regime: classifyRegime(candles),
    holdReturn,
    mnmReturn,
    mnmFees,
    mnmIL,
    mnmInRange: (mnmHoursInRange / totalHours) * 100,
    mnmShiftCount,
    dlmmReturn,
    dlmmFees,
    dlmmIL,
    dlmmInRange: (dlmmHoursInRange / totalHours) * 100,
    dlmmRebalCount,
    dlmmRebalCost,
    clmmReturn,
    clmmFees,
    clmmIL,
    clmmInRange: (clmmHoursInRange / totalHours) * 100,
    clmmRebalCount,
    clmmRebalCost,
    mnmBeatsDlmm: mnmReturn > dlmmReturn,
    mnmBeatsClmm: mnmReturn > clmmReturn,
    mnmBeatsHold: mnmReturn > holdReturn,
  };
}

// ---------------------------------------------------------------------------
// Rolling Window Runner
// ---------------------------------------------------------------------------

export function runRollingWindows(
  allCandles: Candle[],
  config: BacktestConfig,
  binWeights: number[],
  poolShare?: number,
  onProgress?: (label: string, done: number, total: number) => void,
): WindowResult[] {
  const results: WindowResult[] = [];

  for (const horizon of HORIZONS) {
    const windowSize = horizon.hours;
    if (windowSize > allCandles.length) continue;

    let windowCount = 0;
    const totalWindows = Math.ceil((allCandles.length - windowSize) / horizon.stepHours) + 1;

    for (let start = 0; start + windowSize <= allCandles.length; start += horizon.stepHours) {
      const windowCandles = allCandles.slice(start, start + windowSize);
      const result = simulateWindow(windowCandles, config, binWeights, poolShare);
      result.horizon = horizon.label;
      results.push(result);
      windowCount++;

      if (onProgress && windowCount % 20 === 0) {
        onProgress(horizon.label, windowCount, totalWindows);
      }
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// Summarize
// ---------------------------------------------------------------------------

export function summarizeHorizon(results: WindowResult[], label: string): HorizonSummary {
  const hrs = results.filter((r) => r.horizon === label);
  if (hrs.length === 0) {
    return {
      label, windowCount: 0,
      mnmMedian: 0, mnmP25: 0, mnmP75: 0,
      dlmmMedian: 0, clmmMedian: 0, holdMedian: 0,
      mnmBeatsDlmmPct: 0, mnmBeatsClmmPct: 0, mnmBeatsHoldPct: 0,
      regimeBreakdown: [],
    };
  }

  const mnmReturns = hrs.map((r) => r.mnmReturn).sort((a, b) => a - b);
  const holdReturns = hrs.map((r) => r.holdReturn).sort((a, b) => a - b);

  const regimes: MarketRegime[] = ['uptrend', 'downtrend', 'sideways', 'volatile'];
  const regimeBreakdown = regimes.map((regime) => {
    const rResults = hrs.filter((r) => r.regime === regime);
    if (rResults.length === 0) return { regime, count: 0, mnmMedian: 0, dlmmMedian: 0, clmmMedian: 0, mnmWinRate: 0 };
    return {
      regime,
      count: rResults.length,
      mnmMedian: median(rResults.map((r) => r.mnmReturn)),
      dlmmMedian: median(rResults.map((r) => r.dlmmReturn)),
      clmmMedian: median(rResults.map((r) => r.clmmReturn)),
      mnmWinRate: rResults.filter((r) => r.mnmBeatsDlmm).length / rResults.length * 100,
    };
  }).filter((r) => r.count > 0);

  return {
    label,
    windowCount: hrs.length,
    mnmMedian: percentile(mnmReturns, 50),
    mnmP25: percentile(mnmReturns, 25),
    mnmP75: percentile(mnmReturns, 75),
    dlmmMedian: median(hrs.map((r) => r.dlmmReturn)),
    clmmMedian: median(hrs.map((r) => r.clmmReturn)),
    holdMedian: percentile(holdReturns, 50),
    mnmBeatsDlmmPct: hrs.filter((r) => r.mnmBeatsDlmm).length / hrs.length * 100,
    mnmBeatsClmmPct: hrs.filter((r) => r.mnmBeatsClmm).length / hrs.length * 100,
    mnmBeatsHoldPct: hrs.filter((r) => r.mnmBeatsHold).length / hrs.length * 100,
    regimeBreakdown,
  };
}
