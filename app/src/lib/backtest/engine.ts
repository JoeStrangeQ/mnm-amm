// ---------------------------------------------------------------------------
// Backtest Engine — Pure computation, browser-compatible
// Ported from scripts/backtest-multi.ts (no Node.js imports)
// ---------------------------------------------------------------------------

import type {
  Candle,
  MarketRegime,
  WindowResult,
  HorizonSummary,
  SensitivityResult,
  BacktestConfig,
} from './types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const HORIZONS: Array<{ label: string; hours: number; stepHours: number }> = [
  { label: '1 Week',   hours: 7 * 24,    stepHours: 24 },
  { label: '1 Month',  hours: 30 * 24,   stepHours: 24 },
  { label: '3 Months', hours: 90 * 24,   stepHours: 72 },
  { label: '6 Months', hours: 180 * 24,  stepHours: 168 },
  { label: '1 Year',   hours: 365 * 24,  stepHours: 168 },
  { label: '2 Years',  hours: 730 * 24,  stepHours: 168 },
];

export const POOL_SHARE_SCENARIOS = [
  { label: '0.01%',  share: 0.0001, desc: 'New pool' },
  { label: '0.05%',  share: 0.0005, desc: 'Small pool' },
  { label: '0.10%',  share: 0.001,  desc: 'Baseline' },
  { label: '0.50%',  share: 0.005,  desc: 'Established' },
  { label: '1.00%',  share: 0.01,   desc: 'Top tier' },
  { label: '2.00%',  share: 0.02,   desc: 'Market leader' },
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
// Single Window Simulation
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

  let staticCenter = refBinId;
  const halfBins = config.numBins / 2;
  let staticLower = staticCenter - halfBins;
  let staticUpper = staticCenter + halfBins - 1;
  let staticFees = 0;
  let staticHoursInRange = 0;

  let shiftCenter = refBinId;
  let shiftLower = shiftCenter - halfBins;
  let shiftUpper = shiftCenter + halfBins - 1;
  let shiftFees = 0;
  let shiftHoursInRange = 0;
  let shiftCount = 0;
  let rebalanceCost = 0;
  let shiftInitialPrice = startPrice;

  // ── DLMM with manual rebalancing model ──
  // Same bin structure as MnM, but rebalancing requires withdraw/swap/re-deposit
  // Each rebalance incurs rebalanceCostBps friction (typical: 50-150bps per reposition)
  let dlmmRebalCenter = refBinId;
  let dlmmRebalLower = dlmmRebalCenter - halfBins;
  let dlmmRebalUpper = dlmmRebalCenter + halfBins - 1;
  let dlmmRebalFees = 0;
  let dlmmRebalHoursInRange = 0;
  let dlmmRebalCount = 0;
  let dlmmRebalCost = 0;
  let dlmmRebalInitialPrice = startPrice;
  // Use a higher rebalance cost for manual DLMM (default 50bps if config is 0, else config * 2)
  const dlmmRebalCostBps = config.rebalanceCostBps > 0 ? config.rebalanceCostBps * 2 : 50;

  // ── Static DLMM with rebalancing model ──
  // Same as static but rebalances when out of range (with friction cost)
  let staticRebalCenter = refBinId;
  let staticRebalLower = staticRebalCenter - halfBins;
  let staticRebalUpper = staticRebalCenter + halfBins - 1;
  let staticRebalFees = 0;
  let staticRebalHoursInRange = 0;
  let staticRebalCount = 0;
  let staticRebalCost = 0;
  let staticRebalInitialPrice = startPrice;
  // Static DLMM rebalance cost: same as dlmmRebal (withdraw/swap/re-deposit friction)
  const staticRebalCostBps = dlmmRebalCostBps;

  // ── CLMM model (Uniswap v3 / Orca style, concentrated range with rebalancing) ──
  // Uses tighter concentration (2x narrower) — rebalances when out of range
  const clmmHalfBins = Math.max(Math.floor(halfBins / 2), 2);
  let clmmCenter = refBinId;
  let clmmLower = clmmCenter - clmmHalfBins;
  let clmmUpper = clmmCenter + clmmHalfBins - 1;
  let clmmFees = 0;
  let clmmHoursInRange = 0;
  let clmmRebalCount = 0;
  let clmmRebalCost = 0;
  let clmmInitialPrice = startPrice;
  // CLMM concentrates liquidity → higher effective fee capture when in range
  // but narrower range → more IL and more time out of range
  const clmmConcentrationFactor = config.numBins / (clmmHalfBins * 2);
  // CLMM rebalance cost: higher than DLMM because tighter range means more frequent repositions
  // and each reposition on Orca/Uni v3 requires close position + swap + open new position
  const clmmRebalCostBps = dlmmRebalCostBps;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const price = c.close;

    const highBin = priceToBinId(c.high, config.binStep, startPrice, refBinId);
    const lowBin = priceToBinId(c.low, config.binStep, startPrice, refBinId);
    const closeBin = priceToBinId(price, config.binStep, startPrice, refBinId);

    const staticCloseInRange = closeBin >= staticLower && closeBin <= staticUpper;
    const staticHighOut = highBin > staticUpper;
    const staticLowOut = lowBin < staticLower;
    const staticFullyOut = staticHighOut && staticLowOut;
    const staticInRange = staticCloseInRange && !staticFullyOut;

    if (staticInRange) {
      staticHoursInRange++;
      const dexVolume = c.volume / config.dexVolumeDiscount;
      // When compounding, earned fees increase effective position size → higher pool share
      const staticEffectiveShare = config.compound
        ? poolShare * (1 + staticFees / config.initialDeposit)
        : poolShare;
      staticFees += dexVolume * staticEffectiveShare * config.feeBps / 10_000;
    }

    // Static DLMM with rebalancing: same bin width, rebalances when out of range
    {
      const srCloseInRange = closeBin >= staticRebalLower && closeBin <= staticRebalUpper;
      const srHighOut = highBin > staticRebalUpper;
      const srLowOut = lowBin < staticRebalLower;
      const srFullyOut = srHighOut && srLowOut;
      const srInRange = srCloseInRange && !srFullyOut;

      if (srInRange) {
        staticRebalHoursInRange++;
        const dexVolume = c.volume / config.dexVolumeDiscount;
        const srEffectiveShare = config.compound
          ? poolShare * (1 + staticRebalFees / config.initialDeposit)
          : poolShare;
        staticRebalFees += dexVolume * srEffectiveShare * config.feeBps / 10_000;
      }

      // Static rebalance check (same interval as MnM shift)
      if (i > 0 && i % config.shiftIntervalHours === 0) {
        const drift = Math.abs(closeBin - staticRebalCenter);
        if (drift > config.shiftThresholdBins) {
          staticRebalCenter = closeBin;
          staticRebalLower = staticRebalCenter - halfBins;
          staticRebalUpper = staticRebalCenter + halfBins - 1;

          const holdEquiv = holdSol * price + holdUsdc;
          const ilFactor = computeILFactor(price, staticRebalInitialPrice, staticRebalCenter, config, binWeights);
          const currentVal = Math.max(0, holdEquiv * (1 + ilFactor) + staticRebalFees);
          const cost = currentVal * staticRebalCostBps / 10_000;
          staticRebalCost += cost;
          staticRebalFees -= cost;
          staticRebalCount++;
          staticRebalInitialPrice = price;
        }
      }
    }

    const shiftCloseInRange = closeBin >= shiftLower && closeBin <= shiftUpper;
    const shiftHighOut = highBin > shiftUpper;
    const shiftLowOut = lowBin < shiftLower;
    const shiftFullyOut = shiftHighOut && shiftLowOut;
    const shiftInRange = shiftCloseInRange && !shiftFullyOut;

    if (shiftInRange) {
      shiftHoursInRange++;
      const dexVolume = c.volume / config.dexVolumeDiscount;
      const shiftEffectiveShare = config.compound
        ? poolShare * (1 + shiftFees / config.initialDeposit)
        : poolShare;
      shiftFees += dexVolume * shiftEffectiveShare * config.feeBps / 10_000;
    }

    // DLMM with manual rebalancing: same bins, but rebalance triggers cost friction
    {
      const dlmmCloseInRange = closeBin >= dlmmRebalLower && closeBin <= dlmmRebalUpper;
      const dlmmHighOut = highBin > dlmmRebalUpper;
      const dlmmLowOut = lowBin < dlmmRebalLower;
      const dlmmFullyOut = dlmmHighOut && dlmmLowOut;
      const dlmmInRange = dlmmCloseInRange && !dlmmFullyOut;

      if (dlmmInRange) {
        dlmmRebalHoursInRange++;
        const dexVolume = c.volume / config.dexVolumeDiscount;
        const dlmmEffectiveShare = config.compound
          ? poolShare * (1 + dlmmRebalFees / config.initialDeposit)
          : poolShare;
        dlmmRebalFees += dexVolume * dlmmEffectiveShare * config.feeBps / 10_000;
      }

      // DLMM rebalance check (same interval as MnM shift, but with higher friction)
      if (i > 0 && i % config.shiftIntervalHours === 0) {
        const drift = Math.abs(closeBin - dlmmRebalCenter);
        if (drift > config.shiftThresholdBins) {
          dlmmRebalCenter = closeBin;
          dlmmRebalLower = dlmmRebalCenter - halfBins;
          dlmmRebalUpper = dlmmRebalCenter + halfBins - 1;

          const holdEquiv = holdSol * price + holdUsdc;
          const ilFactor = computeILFactor(price, dlmmRebalInitialPrice, dlmmRebalCenter, config, binWeights);
          const currentVal = Math.max(0, holdEquiv * (1 + ilFactor) + dlmmRebalFees);
          const cost = currentVal * dlmmRebalCostBps / 10_000;
          dlmmRebalCost += cost;
          dlmmRebalFees -= cost;
          dlmmRebalCount++;
          dlmmRebalInitialPrice = price;
        }
      }
    }

    // CLMM: tighter range, higher concentration, with rebalancing
    {
      const clmmCloseInRange = closeBin >= clmmLower && closeBin <= clmmUpper;
      if (clmmCloseInRange) {
        clmmHoursInRange++;
        const dexVolume = c.volume / config.dexVolumeDiscount;
        const clmmEffectiveShare = config.compound
          ? poolShare * (1 + clmmFees / config.initialDeposit) * clmmConcentrationFactor
          : poolShare * clmmConcentrationFactor;
        clmmFees += dexVolume * clmmEffectiveShare * config.feeBps / 10_000;
      }

      // CLMM rebalance check — tighter range means we use a proportionally smaller threshold
      const clmmThreshold = Math.max(1, Math.floor(config.shiftThresholdBins / 2));
      if (i > 0 && i % config.shiftIntervalHours === 0) {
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

    if (i > 0 && i % config.shiftIntervalHours === 0) {
      const drift = Math.abs(closeBin - shiftCenter);
      if (drift > config.shiftThresholdBins) {
        shiftCenter = closeBin;
        shiftLower = shiftCenter - halfBins;
        shiftUpper = shiftCenter + halfBins - 1;

        const holdEquiv = holdSol * price + holdUsdc;
        const ilFactor = computeILFactor(price, shiftInitialPrice, shiftCenter, config, binWeights);
        const currentVal = holdEquiv * (1 + ilFactor) + shiftFees;
        const cost = Math.max(0, currentVal) * config.rebalanceCostBps / 10_000;
        rebalanceCost += cost;
        shiftFees -= cost;
        shiftCount++;
        shiftInitialPrice = price;
      }
    }
  }

  const holdValue = holdSol * endPrice + holdUsdc;
  const holdReturn = ((holdValue - config.initialDeposit) / config.initialDeposit) * 100;

  const staticILFactor = computeILFactor(endPrice, startPrice, refBinId, config, binWeights);
  const staticBase = holdValue * (1 + staticILFactor);
  const staticValue = staticBase + staticFees;
  const staticReturn = ((staticValue - config.initialDeposit) / config.initialDeposit) * 100;
  const staticIL = holdValue * staticILFactor;

  const shiftILFactor = computeILFactor(endPrice, shiftInitialPrice, shiftCenter, config, binWeights);
  const shiftBase = holdValue * (1 + shiftILFactor);
  const shiftValue = shiftBase + shiftFees;
  const shiftReturn = ((shiftValue - config.initialDeposit) / config.initialDeposit) * 100;
  const shiftIL = holdValue * shiftILFactor;

  // DLMM rebal IL: same bin structure, rebalanced to current center
  const dlmmRebalILFactor = computeILFactor(endPrice, dlmmRebalInitialPrice, dlmmRebalCenter, config, binWeights);
  const dlmmRebalBase = holdValue * (1 + dlmmRebalILFactor);
  const dlmmRebalValue = dlmmRebalBase + dlmmRebalFees;
  const dlmmRebalReturn = ((dlmmRebalValue - config.initialDeposit) / config.initialDeposit) * 100;
  const dlmmRebalIL = holdValue * dlmmRebalILFactor;

  // Static rebal IL: same bin structure, rebalanced to current center
  const staticRebalILFactor = computeILFactor(endPrice, staticRebalInitialPrice, staticRebalCenter, config, binWeights);
  const staticRebalBase = holdValue * (1 + staticRebalILFactor);
  const staticRebalValue = staticRebalBase + staticRebalFees;
  const staticRebalReturn = ((staticRebalValue - config.initialDeposit) / config.initialDeposit) * 100;
  const staticRebalIL = holdValue * staticRebalILFactor;

  // CLMM IL: uses tighter CLMM range, rebalanced to current center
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
    staticReturn,
    shiftReturn,
    staticFees,
    shiftFees,
    staticIL,
    shiftIL,
    staticInRange: (staticHoursInRange / totalHours) * 100,
    shiftInRange: (shiftHoursInRange / totalHours) * 100,
    shiftCount,
    rebalanceCost,
    shiftBeatsStatic: shiftReturn > staticReturn,
    shiftBeatsHold: shiftReturn > holdReturn,
    dlmmRebalReturn,
    dlmmRebalFees,
    dlmmRebalIL,
    dlmmRebalCost,
    dlmmRebalCount,
    dlmmRebalInRange: (dlmmRebalHoursInRange / totalHours) * 100,
    staticRebalReturn,
    staticRebalFees,
    staticRebalIL,
    staticRebalCost,
    staticRebalCount,
    staticRebalInRange: (staticRebalHoursInRange / totalHours) * 100,
    clmmReturn,
    clmmFees,
    clmmIL,
    clmmInRange: (clmmHoursInRange / totalHours) * 100,
    clmmRebalCost,
    clmmRebalCount,
    shiftBeatsDlmmRebal: shiftReturn > dlmmRebalReturn,
    shiftBeatsClmm: shiftReturn > clmmReturn,
    shiftBeatsStaticRebal: shiftReturn > staticRebalReturn,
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
      shiftMedian: 0, shiftP10: 0, shiftP25: 0, shiftP75: 0, shiftP90: 0, shiftBest: 0, shiftWorst: 0,
      staticMedian: 0, staticP10: 0, staticP25: 0, staticP75: 0, staticP90: 0, holdMedian: 0,
      advantageMedian: 0, advantageP10: 0, advantageP25: 0, advantageP75: 0, advantageP90: 0,
      shiftBeatsStaticPct: 0, shiftBeatsHoldPct: 0,
      medianInRangeStatic: 0, medianInRangeShift: 0, medianShiftCount: 0, medianFeesDelta: 0,
      staticRebalMedian: 0, dlmmRebalMedian: 0, clmmMedian: 0, shiftBeatsStaticRebalPct: 0, shiftBeatsDlmmRebalPct: 0, shiftBeatsClmmPct: 0,
      regimeBreakdown: [],
    };
  }

  const shiftReturns = hrs.map((r) => r.shiftReturn).sort((a, b) => a - b);
  const staticReturns = hrs.map((r) => r.staticReturn).sort((a, b) => a - b);
  const holdReturns = hrs.map((r) => r.holdReturn).sort((a, b) => a - b);
  const advantageSpreads = hrs.map((r) => r.shiftReturn - r.staticReturn).sort((a, b) => a - b);

  const regimes: MarketRegime[] = ['uptrend', 'downtrend', 'sideways', 'volatile'];
  const regimeBreakdown = regimes.map((regime) => {
    const rResults = hrs.filter((r) => r.regime === regime);
    if (rResults.length === 0) return { regime, count: 0, shiftWinRate: 0, shiftMedianReturn: 0, staticMedianReturn: 0 };
    return {
      regime,
      count: rResults.length,
      shiftWinRate: rResults.filter((r) => r.shiftBeatsStatic).length / rResults.length * 100,
      shiftMedianReturn: median(rResults.map((r) => r.shiftReturn)),
      staticMedianReturn: median(rResults.map((r) => r.staticReturn)),
    };
  }).filter((r) => r.count > 0);

  return {
    label,
    windowCount: hrs.length,
    shiftMedian: percentile(shiftReturns, 50),
    shiftP10: percentile(shiftReturns, 10),
    shiftP25: percentile(shiftReturns, 25),
    shiftP75: percentile(shiftReturns, 75),
    shiftP90: percentile(shiftReturns, 90),
    shiftBest: shiftReturns[shiftReturns.length - 1],
    shiftWorst: shiftReturns[0],
    staticMedian: percentile(staticReturns, 50),
    staticP10: percentile(staticReturns, 10),
    staticP25: percentile(staticReturns, 25),
    staticP75: percentile(staticReturns, 75),
    staticP90: percentile(staticReturns, 90),
    holdMedian: percentile(holdReturns, 50),
    advantageMedian: percentile(advantageSpreads, 50),
    advantageP10: percentile(advantageSpreads, 10),
    advantageP25: percentile(advantageSpreads, 25),
    advantageP75: percentile(advantageSpreads, 75),
    advantageP90: percentile(advantageSpreads, 90),
    shiftBeatsStaticPct: hrs.filter((r) => r.shiftBeatsStatic).length / hrs.length * 100,
    shiftBeatsHoldPct: hrs.filter((r) => r.shiftBeatsHold).length / hrs.length * 100,
    medianInRangeStatic: median(hrs.map((r) => r.staticInRange)),
    medianInRangeShift: median(hrs.map((r) => r.shiftInRange)),
    medianShiftCount: median(hrs.map((r) => r.shiftCount)),
    medianFeesDelta: median(hrs.map((r) => r.shiftFees - r.staticFees)),
    staticRebalMedian: median(hrs.map((r) => r.staticRebalReturn)),
    dlmmRebalMedian: median(hrs.map((r) => r.dlmmRebalReturn)),
    clmmMedian: median(hrs.map((r) => r.clmmReturn)),
    shiftBeatsStaticRebalPct: hrs.filter((r) => r.shiftBeatsStaticRebal).length / hrs.length * 100,
    shiftBeatsDlmmRebalPct: hrs.filter((r) => r.shiftBeatsDlmmRebal).length / hrs.length * 100,
    shiftBeatsClmmPct: hrs.filter((r) => r.shiftBeatsClmm).length / hrs.length * 100,
    regimeBreakdown,
  };
}

// ---------------------------------------------------------------------------
// Sensitivity Analysis
// ---------------------------------------------------------------------------

export function runSensitivityAnalysis(
  allCandles: Candle[],
  config: BacktestConfig,
  binWeights: number[],
  onProgress?: (scenario: string, idx: number, total: number) => void,
): SensitivityResult[] {
  const results: SensitivityResult[] = [];

  for (let i = 0; i < POOL_SHARE_SCENARIOS.length; i++) {
    const scenario = POOL_SHARE_SCENARIOS[i];
    if (onProgress) onProgress(scenario.label, i, POOL_SHARE_SCENARIOS.length);

    const windowResults = runRollingWindows(allCandles, config, binWeights, scenario.share);
    const summaries = HORIZONS.map((h) => summarizeHorizon(windowResults, h.label));

    const threeMonth = summaries.find((s) => s.label === '3 Months');
    const oneYear = summaries.find((s) => s.label === '1 Year');

    results.push({
      poolShareLabel: scenario.label,
      poolShare: scenario.share,
      desc: scenario.desc,
      horizonSummaries: summaries,
      threeMonthShiftMedian: threeMonth?.shiftMedian ?? 0,
      threeMonthStaticMedian: threeMonth?.staticMedian ?? 0,
      threeMonthHoldMedian: threeMonth?.holdMedian ?? 0,
      threeMonthWinRate: threeMonth?.shiftBeatsStaticPct ?? 0,
      oneYearShiftMedian: oneYear?.shiftMedian ?? 0,
      oneYearStaticMedian: oneYear?.staticMedian ?? 0,
      oneYearHoldMedian: oneYear?.holdMedian ?? 0,
      oneYearWinRate: oneYear?.shiftBeatsStaticPct ?? 0,
      threeMonthBeatsHold: (threeMonth?.shiftMedian ?? 0) > (threeMonth?.holdMedian ?? 0),
      oneYearBeatsHold: (oneYear?.shiftMedian ?? 0) > (oneYear?.holdMedian ?? 0),
    });
  }

  return results;
}

// ---------------------------------------------------------------------------
// Latest Windows
// ---------------------------------------------------------------------------

export function getLatestWindows(results: WindowResult[]): WindowResult[] {
  const latest: WindowResult[] = [];
  for (const horizon of HORIZONS) {
    const hrs = results.filter((r) => r.horizon === horizon.label);
    if (hrs.length > 0) latest.push(hrs[hrs.length - 1]);
  }
  return latest;
}
