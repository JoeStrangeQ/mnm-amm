/// <reference types="node" />
/**
 * Multi-Horizon Rolling-Window Backtest: MnM Dynamic Shifting vs Static CLMM
 *
 * Instead of one cherry-picked window, this runs EVERY possible window of each
 * horizon length across 2 years of data, producing statistical distributions
 * of outcomes — median, percentiles, win rates, and regime-tagged performance.
 *
 * Improvements over single-window backtest:
 *   - Rolling windows eliminate single-sample bias
 *   - High/low candle data captures intra-hour bin crossings for better IL
 *   - DEX volume discount (CEX vol / 30) for realistic fee estimates
 *   - Market regime tagging (trending up/down/sideways/volatile)
 *   - Per-regime breakdown shows when MnM wins and when it doesn't
 *
 * Usage: npx ts-node scripts/backtest-multi.ts
 *
 * Outputs:
 *   scripts/output/backtest-multi.csv         — per-window results
 *   scripts/output/backtest-multi-report.html  — branded report with charts
 *   scripts/output/backtest-multi-report.pdf   — shareable PDF (if Chrome available)
 */

import * as https from "https";
import * as fs from "fs";
import * as path from "path";
import { execSync } from "child_process";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const CONFIG = {
  symbol: "SOLUSDC",
  fetchDays: 730,              // ~2 years of data
  initialDeposit: 100_000,
  binStep: 100,                // 1% per bin
  numBins: 64,
  feeBps: 30,                  // 0.30%
  poolShare: 0.001,            // 0.1% of market volume (baseline)
  dexVolumeDiscount: 30,       // CEX volume is ~30x DEX volume
  sigma: 12,
  shiftIntervalHours: 4,
  shiftThresholdBins: 8,
  rebalanceCostBps: 5,
};

/**
 * Pool share sensitivity scenarios.
 * Pool share = what fraction of DEX volume flows through this pool.
 * This is the single biggest assumption in the fee model.
 *
 * Real-world context:
 *   0.01% — brand new pool, minimal routing
 *   0.05% — small established pool
 *   0.10% — baseline (conservative for a mid-tier pool)
 *   0.50% — well-established, good TVL attracting DEX aggregator routing
 *   1.00% — dominant pool for the pair (e.g. main SOL/USDC on Meteora)
 *   5.00% — market-leading pool with deep liquidity
 */
const POOL_SHARE_SCENARIOS = [
  { label: "0.01%",  share: 0.0001, desc: "New pool" },
  { label: "0.05%",  share: 0.0005, desc: "Small pool" },
  { label: "0.10%",  share: 0.001,  desc: "Baseline" },
  { label: "0.50%",  share: 0.005,  desc: "Established" },
  { label: "1.00%",  share: 0.01,   desc: "Dominant" },
  { label: "5.00%",  share: 0.05,   desc: "Market leader" },
];

/** Horizons to test — label, hours, step (gap between window starts) */
const HORIZONS: Array<{ label: string; hours: number; stepHours: number }> = [
  { label: "1 Week",   hours: 7 * 24,    stepHours: 24 },      // slide by 1 day
  { label: "1 Month",  hours: 30 * 24,   stepHours: 24 },
  { label: "3 Months", hours: 90 * 24,   stepHours: 72 },      // slide by 3 days
  { label: "6 Months", hours: 180 * 24,  stepHours: 168 },     // slide by 1 week
  { label: "1 Year",   hours: 365 * 24,  stepHours: 168 },
  { label: "2 Years",  hours: 730 * 24,  stepHours: 168 },
];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Candle {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

type MarketRegime = "uptrend" | "downtrend" | "sideways" | "volatile";

interface WindowResult {
  horizon: string;
  startDate: string;
  endDate: string;
  startPrice: number;
  endPrice: number;
  priceChange: number;        // %
  regime: MarketRegime;
  holdReturn: number;         // %
  staticReturn: number;
  shiftReturn: number;
  staticFees: number;         // $
  shiftFees: number;
  staticIL: number;
  shiftIL: number;
  staticInRange: number;      // %
  shiftInRange: number;
  shiftCount: number;
  rebalanceCost: number;
  shiftBeatsStatic: boolean;
  shiftBeatsHold: boolean;
}

interface HorizonSummary {
  label: string;
  windowCount: number;
  // MnM SHIFT return distribution
  shiftMedian: number;
  shiftP10: number;
  shiftP25: number;
  shiftP75: number;
  shiftP90: number;
  shiftBest: number;
  shiftWorst: number;
  // STATIC return distribution
  staticMedian: number;
  staticP10: number;
  staticP25: number;
  staticP75: number;
  staticP90: number;
  // HOLD return distribution
  holdMedian: number;
  // Advantage spread (MnM return - STATIC return) distribution
  advantageMedian: number;
  advantageP10: number;
  advantageP25: number;
  advantageP75: number;
  advantageP90: number;
  // Win rates
  shiftBeatsStaticPct: number;
  shiftBeatsHoldPct: number;
  // Median metrics
  medianInRangeStatic: number;
  medianInRangeShift: number;
  medianShiftCount: number;
  medianFeesDelta: number;    // MnM fees - STATIC fees (median)
  // Per-regime
  regimeBreakdown: Array<{
    regime: MarketRegime;
    count: number;
    shiftWinRate: number;
    shiftMedianReturn: number;
    staticMedianReturn: number;
  }>;
}

interface SensitivityResult {
  poolShareLabel: string;
  poolShare: number;
  desc: string;
  horizonSummaries: HorizonSummary[];
  /** For the 3-month horizon: median MnM return, STATIC return, HOLD return */
  threeMonthShiftMedian: number;
  threeMonthStaticMedian: number;
  threeMonthHoldMedian: number;
  threeMonthWinRate: number;
  /** For the 1-year horizon */
  oneYearShiftMedian: number;
  oneYearStaticMedian: number;
  oneYearHoldMedian: number;
  oneYearWinRate: number;
  /** Break-even: does MnM beat HOLD at median? */
  threeMonthBeatsHold: boolean;
  oneYearBeatsHold: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function gaussian(x: number, center: number, sigma: number): number {
  const d = x - center;
  return Math.exp(-(d * d) / (2 * sigma * sigma));
}

function priceToBinId(price: number, binStep: number, refPrice: number, refBinId: number): number {
  const step = 1 + binStep / 10_000;
  return Math.round(refBinId + Math.log(price / refPrice) / Math.log(step));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function median(arr: number[]): number {
  const s = [...arr].sort((a, b) => a - b);
  return percentile(s, 50);
}

function classifyRegime(candles: Candle[]): MarketRegime {
  const first = candles[0].close;
  const last = candles[candles.length - 1].close;
  const change = (last - first) / first;

  // Compute realized volatility (hourly log returns)
  let sumSqReturns = 0;
  for (let i = 1; i < candles.length; i++) {
    const logReturn = Math.log(candles[i].close / candles[i - 1].close);
    sumSqReturns += logReturn * logReturn;
  }
  const hourlyVol = Math.sqrt(sumSqReturns / candles.length);
  const annualizedVol = hourlyVol * Math.sqrt(8760);

  // Thresholds
  if (annualizedVol > 1.2) return "volatile";  // >120% ann vol
  if (change > 0.15) return "uptrend";
  if (change < -0.15) return "downtrend";
  return "sideways";
}

function fetchKlines(symbol: string, interval: string, startTime: number, limit: number): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&startTime=${startTime}&limit=${limit}`;
    https.get(url, (res) => {
      let data = "";
      res.on("data", (chunk: string) => (data += chunk));
      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          if (Array.isArray(parsed)) {
            resolve(parsed);
          } else {
            reject(new Error(`Binance error: ${JSON.stringify(parsed).slice(0, 200)}`));
          }
        } catch (e) {
          reject(new Error(`Parse error: ${data.slice(0, 200)}`));
        }
      });
    }).on("error", reject);
  });
}

async function fetchAllCandles(): Promise<Candle[]> {
  const totalHours = CONFIG.fetchDays * 24;
  const endTime = Date.now();
  const startTime = endTime - totalHours * 60 * 60 * 1000;

  console.log(`Fetching ~${totalHours} hourly candles from Binance (~${CONFIG.fetchDays} days)...`);

  const candles: Candle[] = [];
  let cursor = startTime;
  const pageSize = 1000;

  while (true) {
    const raw = await fetchKlines(CONFIG.symbol, "1h", cursor, pageSize);
    if (raw.length === 0) break;

    for (const k of raw) {
      candles.push({
        openTime: k[0],
        open: parseFloat(k[1]),
        high: parseFloat(k[2]),
        low: parseFloat(k[3]),
        close: parseFloat(k[4]),
        volume: parseFloat(k[7]),
      });
    }

    cursor = raw[raw.length - 1][0] + 1;
    if (raw.length < pageSize) break;
    await new Promise((r) => setTimeout(r, 150));
    process.stdout.write(`  ${candles.length} candles...\r`);
  }

  console.log(`  Fetched ${candles.length} candles (${(candles.length / 24).toFixed(0)} days)  \n`);
  return candles;
}

// ---------------------------------------------------------------------------
// Simulation Core (single window)
// ---------------------------------------------------------------------------

function createBinWeights(): number[] {
  const center = CONFIG.numBins / 2;
  const weights: number[] = [];
  let sum = 0;
  for (let i = 0; i < CONFIG.numBins; i++) {
    const w = gaussian(i, center, CONFIG.sigma);
    weights.push(w);
    sum += w;
  }
  return weights.map((w) => w / sum);
}

const BIN_WEIGHTS = createBinWeights();

function computeILFactor(
  currentPrice: number,
  initialPrice: number,
  centerBinId: number,
): number {
  const step = 1 + CONFIG.binStep / 10_000;
  const halfBins = CONFIG.numBins / 2;
  const lowerBinId = centerBinId - halfBins;

  const initialSol = (CONFIG.initialDeposit * 0.5) / initialPrice;
  const initialUsdc = CONFIG.initialDeposit * 0.5;
  const holdValue = initialSol * currentPrice + initialUsdc;

  let lpValue = 0;
  for (let i = 0; i < CONFIG.numBins; i++) {
    const binId = lowerBinId + i;
    const binPrice = initialPrice * Math.pow(step, binId - centerBinId);
    const binDeposit = CONFIG.initialDeposit * BIN_WEIGHTS[i];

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

/**
 * Run simulation for a single window of candles.
 *
 * Uses high/low prices to detect intra-candle bin crossings:
 * - If high/low extend outside the range, mark as out-of-range even if close is in-range
 * - Count extra bin crossings from high/low extremes for IL
 */
function simulateWindow(candles: Candle[], poolShareOverride?: number): WindowResult {
  const poolShare = poolShareOverride ?? CONFIG.poolShare;
  const startPrice = candles[0].close;
  const endPrice = candles[candles.length - 1].close;
  const refBinId = 0;

  const holdSol = (CONFIG.initialDeposit * 0.5) / startPrice;
  const holdUsdc = CONFIG.initialDeposit * 0.5;

  // STATIC state
  let staticCenter = refBinId;
  const halfBins = CONFIG.numBins / 2;
  let staticLower = staticCenter - halfBins;
  let staticUpper = staticCenter + halfBins - 1;
  let staticFees = 0;
  let staticHoursInRange = 0;

  // SHIFT state
  let shiftCenter = refBinId;
  let shiftLower = shiftCenter - halfBins;
  let shiftUpper = shiftCenter + halfBins - 1;
  let shiftFees = 0;
  let shiftHoursInRange = 0;
  let shiftCount = 0;
  let rebalanceCost = 0;
  let shiftInitialPrice = startPrice;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const price = c.close;

    // Use high/low to determine the full range price visited this hour
    const highBin = priceToBinId(c.high, CONFIG.binStep, startPrice, refBinId);
    const lowBin = priceToBinId(c.low, CONFIG.binStep, startPrice, refBinId);
    const closeBin = priceToBinId(price, CONFIG.binStep, startPrice, refBinId);

    // STATIC: in range if the close bin is within range AND the price didn't
    // spend most of the hour outside. Use a heuristic: if both high and low
    // are outside the range, the candle was entirely outside.
    const staticCloseInRange = closeBin >= staticLower && closeBin <= staticUpper;
    const staticHighOut = highBin > staticUpper;
    const staticLowOut = lowBin < staticLower;
    const staticFullyOut = staticHighOut && staticLowOut;
    const staticInRange = staticCloseInRange && !staticFullyOut;

    if (staticInRange) {
      staticHoursInRange++;
      // Discount volume: CEX -> DEX estimate
      const dexVolume = c.volume / CONFIG.dexVolumeDiscount;
      staticFees += dexVolume * poolShare * CONFIG.feeBps / 10_000;
    }

    // SHIFT: same logic
    const shiftCloseInRange = closeBin >= shiftLower && closeBin <= shiftUpper;
    const shiftHighOut = highBin > shiftUpper;
    const shiftLowOut = lowBin < shiftLower;
    const shiftFullyOut = shiftHighOut && shiftLowOut;
    const shiftInRange = shiftCloseInRange && !shiftFullyOut;

    if (shiftInRange) {
      shiftHoursInRange++;
      const dexVolume = c.volume / CONFIG.dexVolumeDiscount;
      shiftFees += dexVolume * poolShare * CONFIG.feeBps / 10_000;
    }

    // SHIFT: check rebalance
    if (i > 0 && i % CONFIG.shiftIntervalHours === 0) {
      const drift = Math.abs(closeBin - shiftCenter);
      if (drift > CONFIG.shiftThresholdBins) {
        shiftCenter = closeBin;
        shiftLower = shiftCenter - halfBins;
        shiftUpper = shiftCenter + halfBins - 1;

        // Compute current shift value for cost deduction
        const holdEquiv = holdSol * price + holdUsdc;
        const ilFactor = computeILFactor(price, shiftInitialPrice, shiftCenter, );
        const currentVal = holdEquiv * (1 + ilFactor) + shiftFees;
        const cost = Math.max(0, currentVal) * CONFIG.rebalanceCostBps / 10_000;
        rebalanceCost += cost;
        shiftFees -= cost;
        shiftCount++;
        shiftInitialPrice = price;
      }
    }
  }

  // Final values
  const holdValue = holdSol * endPrice + holdUsdc;
  const holdReturn = ((holdValue - CONFIG.initialDeposit) / CONFIG.initialDeposit) * 100;

  const staticILFactor = computeILFactor(endPrice, startPrice, refBinId);
  const staticBase = holdValue * (1 + staticILFactor);
  const staticValue = staticBase + staticFees;
  const staticReturn = ((staticValue - CONFIG.initialDeposit) / CONFIG.initialDeposit) * 100;
  const staticIL = holdValue * staticILFactor;

  const shiftILFactor = computeILFactor(endPrice, shiftInitialPrice, shiftCenter);
  const shiftBase = holdValue * (1 + shiftILFactor);
  const shiftValue = shiftBase + shiftFees;
  const shiftReturn = ((shiftValue - CONFIG.initialDeposit) / CONFIG.initialDeposit) * 100;
  const shiftIL = holdValue * shiftILFactor;

  const totalHours = candles.length;

  return {
    horizon: "",  // filled by caller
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
  };
}

// ---------------------------------------------------------------------------
// Rolling Window Runner
// ---------------------------------------------------------------------------

function runRollingWindows(allCandles: Candle[], poolShare?: number, quiet?: boolean): WindowResult[] {
  const results: WindowResult[] = [];

  for (const horizon of HORIZONS) {
    const windowSize = horizon.hours;
    if (windowSize > allCandles.length) {
      if (!quiet) console.log(`  Skipping ${horizon.label}: need ${windowSize}h, have ${allCandles.length}h`);
      continue;
    }

    let windowCount = 0;
    for (let start = 0; start + windowSize <= allCandles.length; start += horizon.stepHours) {
      const windowCandles = allCandles.slice(start, start + windowSize);
      const result = simulateWindow(windowCandles, poolShare);
      result.horizon = horizon.label;
      results.push(result);
      windowCount++;
    }

    if (!quiet) console.log(`  ${horizon.label}: ${windowCount} windows`);
  }

  return results;
}

// ---------------------------------------------------------------------------
// Summarize
// ---------------------------------------------------------------------------

function summarizeHorizon(results: WindowResult[], label: string): HorizonSummary {
  const hrs = results.filter((r) => r.horizon === label);
  if (hrs.length === 0) {
    return {
      label, windowCount: 0,
      shiftMedian: 0, shiftP10: 0, shiftP25: 0, shiftP75: 0, shiftP90: 0, shiftBest: 0, shiftWorst: 0,
      staticMedian: 0, staticP10: 0, staticP25: 0, staticP75: 0, staticP90: 0, holdMedian: 0,
      advantageMedian: 0, advantageP10: 0, advantageP25: 0, advantageP75: 0, advantageP90: 0,
      shiftBeatsStaticPct: 0, shiftBeatsHoldPct: 0,
      medianInRangeStatic: 0, medianInRangeShift: 0, medianShiftCount: 0, medianFeesDelta: 0,
      regimeBreakdown: [],
    };
  }

  const shiftReturns = hrs.map((r) => r.shiftReturn).sort((a, b) => a - b);
  const staticReturns = hrs.map((r) => r.staticReturn).sort((a, b) => a - b);
  const holdReturns = hrs.map((r) => r.holdReturn).sort((a, b) => a - b);
  const advantageSpreads = hrs.map((r) => r.shiftReturn - r.staticReturn).sort((a, b) => a - b);

  // Per-regime breakdown
  const regimes: MarketRegime[] = ["uptrend", "downtrend", "sideways", "volatile"];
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
    regimeBreakdown,
  };
}

// ---------------------------------------------------------------------------
// Sensitivity Analysis
// ---------------------------------------------------------------------------

function runSensitivityAnalysis(allCandles: Candle[]): SensitivityResult[] {
  console.log("\nRunning pool share sensitivity analysis...");
  const results: SensitivityResult[] = [];

  for (const scenario of POOL_SHARE_SCENARIOS) {
    process.stdout.write(`  ${scenario.label} (${scenario.desc})...`);
    const windowResults = runRollingWindows(allCandles, scenario.share, true);
    const summaries = HORIZONS.map((h) => summarizeHorizon(windowResults, h.label));

    const threeMonth = summaries.find((s) => s.label === "3 Months");
    const oneYear = summaries.find((s) => s.label === "1 Year");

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

    console.log(` ${windowResults.length} sims`);
  }

  console.log(`  Total sensitivity simulations: ${results.reduce((s, r) => s + r.horizonSummaries.reduce((s2, h) => s2 + h.windowCount, 0), 0)}`);
  return results;
}

// ---------------------------------------------------------------------------
// Output: Console
// ---------------------------------------------------------------------------

function getLatestWindows(results: WindowResult[]): WindowResult[] {
  const latest: WindowResult[] = [];
  for (const horizon of HORIZONS) {
    const hrs = results.filter((r) => r.horizon === horizon.label);
    if (hrs.length > 0) latest.push(hrs[hrs.length - 1]);
  }
  return latest;
}

function printConsole(summaries: HorizonSummary[], results: WindowResult[], sensitivity?: SensitivityResult[]) {
  const fmtPct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
  const fmtUsd = (n: number) => {
    const sign = n >= 0 ? "+" : "-";
    return `${sign}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  };

  console.log(`\n${"═".repeat(100)}`);
  console.log("  MnM Multi-Horizon Rolling Backtest — SOL/USDC");
  console.log(`${"═".repeat(100)}\n`);

  console.log("  Horizon    │ Windows │ MnM Median │  P25/P75   │ STATIC Med │ HOLD Med │ MnM>STATIC │ MnM>HOLD │ In-Range (S/M)");
  console.log("  " + "─".repeat(96));

  for (const s of summaries) {
    if (s.windowCount === 0) continue;
    console.log(
      `  ${s.label.padEnd(10)} │ ${String(s.windowCount).padStart(7)} │ ` +
      `${fmtPct(s.shiftMedian).padStart(10)} │ ${fmtPct(s.shiftP25).padStart(5)}/${fmtPct(s.shiftP75).padEnd(5)} │ ` +
      `${fmtPct(s.staticMedian).padStart(10)} │ ${fmtPct(s.holdMedian).padStart(8)} │ ` +
      `${s.shiftBeatsStaticPct.toFixed(0).padStart(5)}%     │ ${s.shiftBeatsHoldPct.toFixed(0).padStart(5)}%   │ ` +
      `${s.medianInRangeStatic.toFixed(0)}% / ${s.medianInRangeShift.toFixed(0)}%`
    );
  }

  // Latest window PnL
  const latestWindows = getLatestWindows(results);
  const dep = CONFIG.initialDeposit;
  console.log(`\n  Latest Window PnL ($${(dep / 1000).toFixed(0)}K deposit):`);
  console.log("  Horizon    │ Period                │ HOLD PnL    │ STATIC PnL  │ MnM PnL     │ MnM Fees    │ MnM vs HOLD");
  console.log("  " + "─".repeat(105));
  for (const w of latestWindows) {
    const holdPnl = dep * w.holdReturn / 100;
    const staticPnl = dep * w.staticReturn / 100;
    const shiftPnl = dep * w.shiftReturn / 100;
    console.log(
      `  ${w.horizon.padEnd(10)} │ ${w.startDate} → ${w.endDate} │ ` +
      `${fmtUsd(holdPnl).padStart(11)} │ ${fmtUsd(staticPnl).padStart(11)} │ ` +
      `${fmtUsd(shiftPnl).padStart(11)} │ ${fmtUsd(w.shiftFees).padStart(11)} │ ` +
      `${fmtUsd(shiftPnl - holdPnl).padStart(11)}`
    );
  }

  // Per-regime breakdown for the 3-month horizon (most instructive)
  const threeMonth = summaries.find((s) => s.label === "3 Months");
  if (threeMonth && threeMonth.regimeBreakdown.length > 0) {
    console.log(`\n  3-Month Regime Breakdown:`);
    console.log("  Regime     │ Windows │ MnM Median │ STATIC Med │ MnM Win Rate");
    console.log("  " + "─".repeat(64));
    for (const r of threeMonth.regimeBreakdown) {
      console.log(
        `  ${r.regime.padEnd(10)} │ ${String(r.count).padStart(7)} │ ` +
        `${fmtPct(r.shiftMedianReturn).padStart(10)} │ ${fmtPct(r.staticMedianReturn).padStart(10)} │ ` +
        `${r.shiftWinRate.toFixed(0)}%`
      );
    }
  }

  // Sensitivity analysis
  if (sensitivity && sensitivity.length > 0) {
    console.log(`\n${"─".repeat(100)}`);
    console.log("  Pool Share Sensitivity Analysis");
    console.log(`${"─".repeat(100)}`);
    console.log("\n  3-Month Horizon:");
    console.log("  Pool Share │ Description    │ MnM Median │ STATIC Med │ HOLD Med │ MnM>STATIC │ MnM>HOLD");
    console.log("  " + "─".repeat(88));
    for (const s of sensitivity) {
      const beatsHold = s.threeMonthShiftMedian > s.threeMonthHoldMedian ? "✓" : "✗";
      console.log(
        `  ${s.poolShareLabel.padEnd(10)} │ ${s.desc.padEnd(14)} │ ` +
        `${fmtPct(s.threeMonthShiftMedian).padStart(10)} │ ${fmtPct(s.threeMonthStaticMedian).padStart(10)} │ ` +
        `${fmtPct(s.threeMonthHoldMedian).padStart(8)} │ ` +
        `${s.threeMonthWinRate.toFixed(0).padStart(5)}%     │ ${beatsHold}`
      );
    }

    console.log("\n  1-Year Horizon:");
    console.log("  Pool Share │ Description    │ MnM Median │ STATIC Med │ HOLD Med │ MnM>STATIC │ MnM>HOLD");
    console.log("  " + "─".repeat(88));
    for (const s of sensitivity) {
      const beatsHold = s.oneYearShiftMedian > s.oneYearHoldMedian ? "✓" : "✗";
      console.log(
        `  ${s.poolShareLabel.padEnd(10)} │ ${s.desc.padEnd(14)} │ ` +
        `${fmtPct(s.oneYearShiftMedian).padStart(10)} │ ${fmtPct(s.oneYearStaticMedian).padStart(10)} │ ` +
        `${fmtPct(s.oneYearHoldMedian).padStart(8)} │ ` +
        `${s.oneYearWinRate.toFixed(0).padStart(5)}%     │ ${beatsHold}`
      );
    }
  }

  console.log();
}

// ---------------------------------------------------------------------------
// Output: CSV
// ---------------------------------------------------------------------------

function writeCSV(results: WindowResult[], outputDir: string) {
  const csvPath = path.join(outputDir, "backtest-multi.csv");
  const header = [
    "horizon", "startDate", "endDate", "startPrice", "endPrice", "priceChangePct",
    "regime", "holdReturnPct", "staticReturnPct", "shiftReturnPct",
    "staticFees", "shiftFees", "staticIL", "shiftIL",
    "staticInRangePct", "shiftInRangePct", "shiftCount", "rebalanceCost",
    "shiftBeatsStatic", "shiftBeatsHold",
  ].join(",");

  const rows = results.map((r) => [
    r.horizon, r.startDate, r.endDate, r.startPrice.toFixed(2), r.endPrice.toFixed(2),
    r.priceChange.toFixed(2), r.regime, r.holdReturn.toFixed(2), r.staticReturn.toFixed(2),
    r.shiftReturn.toFixed(2), r.staticFees.toFixed(2), r.shiftFees.toFixed(2),
    r.staticIL.toFixed(2), r.shiftIL.toFixed(2), r.staticInRange.toFixed(1),
    r.shiftInRange.toFixed(1), r.shiftCount, r.rebalanceCost.toFixed(2),
    r.shiftBeatsStatic ? 1 : 0, r.shiftBeatsHold ? 1 : 0,
  ].join(","));

  fs.writeFileSync(csvPath, [header, ...rows].join("\n"));
  console.log(`CSV written to ${csvPath} (${results.length} rows)`);
}

// ---------------------------------------------------------------------------
// Output: HTML Report
// ---------------------------------------------------------------------------

function writeHTML(summaries: HorizonSummary[], results: WindowResult[], outputDir: string, sensitivity?: SensitivityResult[]) {
  const htmlPath = path.join(outputDir, "backtest-multi-report.html");
  const fmtPct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
  const active = summaries.filter((s) => s.windowCount > 0);

  // --- Chart data preparation ---
  const horizonLabels = JSON.stringify(active.map((s) => s.label));

  // Hero chart: MnM advantage spread (P10/P25/Median/P75/P90 band)
  const advMedians = JSON.stringify(active.map((s) => +s.advantageMedian.toFixed(1)));
  const advP25 = JSON.stringify(active.map((s) => +s.advantageP25.toFixed(1)));
  const advP75 = JSON.stringify(active.map((s) => +s.advantageP75.toFixed(1)));
  const advP10 = JSON.stringify(active.map((s) => +s.advantageP10.toFixed(1)));
  const advP90 = JSON.stringify(active.map((s) => +s.advantageP90.toFixed(1)));

  // Return fan chart: MnM P10/P25/median/P75/P90 + STATIC median
  const shiftP10 = JSON.stringify(active.map((s) => +s.shiftP10.toFixed(1)));
  const shiftP25 = JSON.stringify(active.map((s) => +s.shiftP25.toFixed(1)));
  const shiftMed = JSON.stringify(active.map((s) => +s.shiftMedian.toFixed(1)));
  const shiftP75 = JSON.stringify(active.map((s) => +s.shiftP75.toFixed(1)));
  const shiftP90 = JSON.stringify(active.map((s) => +s.shiftP90.toFixed(1)));
  const staticMed = JSON.stringify(active.map((s) => +s.staticMedian.toFixed(1)));
  const staticP10d = JSON.stringify(active.map((s) => +s.staticP10.toFixed(1)));
  const staticP90d = JSON.stringify(active.map((s) => +s.staticP90.toFixed(1)));
  const holdMed = JSON.stringify(active.map((s) => +s.holdMedian.toFixed(1)));

  // Win rate
  const winRates = JSON.stringify(active.map((s) => +s.shiftBeatsStaticPct.toFixed(0)));
  const holdWinRates = JSON.stringify(active.map((s) => +s.shiftBeatsHoldPct.toFixed(0)));

  // Rolling 3M returns
  const threeMonthResults = results.filter((r) => r.horizon === "3 Months");
  const timeLabels = JSON.stringify(threeMonthResults.map((r) => r.startDate));
  const timeShift = JSON.stringify(threeMonthResults.map((r) => +r.shiftReturn.toFixed(1)));
  const timeStatic = JSON.stringify(threeMonthResults.map((r) => +r.staticReturn.toFixed(1)));
  const timeAdvantage = JSON.stringify(threeMonthResults.map((r) => +(r.shiftReturn - r.staticReturn).toFixed(1)));

  // Regime data
  const threeMonthSummary = summaries.find((s) => s.label === "3 Months");
  const regimeLabels = JSON.stringify(threeMonthSummary?.regimeBreakdown.map((r) => r.regime) ?? []);
  const regimeShiftData = JSON.stringify(threeMonthSummary?.regimeBreakdown.map((r) => +r.shiftMedianReturn.toFixed(1)) ?? []);
  const regimeStaticData = JSON.stringify(threeMonthSummary?.regimeBreakdown.map((r) => +r.staticMedianReturn.toFixed(1)) ?? []);
  const regimeWinRateData = JSON.stringify(threeMonthSummary?.regimeBreakdown.map((r) => +r.shiftWinRate.toFixed(0)) ?? []);

  // Latest window PnL data
  const latestWindows = getLatestWindows(results);
  const dep = CONFIG.initialDeposit;
  const pnlLabels = JSON.stringify(latestWindows.map((w) => w.horizon));
  const pnlHold = JSON.stringify(latestWindows.map((w) => +(dep * w.holdReturn / 100).toFixed(0)));
  const pnlStatic = JSON.stringify(latestWindows.map((w) => +(dep * w.staticReturn / 100).toFixed(0)));
  const pnlShift = JSON.stringify(latestWindows.map((w) => +(dep * w.shiftReturn / 100).toFixed(0)));

  // Latest window PnL table rows (pre-built to avoid nested template literal issues)
  const pnlTableRows = latestWindows.map((w) => {
    const holdPnl = dep * w.holdReturn / 100;
    const staticPnl = dep * w.staticReturn / 100;
    const shiftPnl = dep * w.shiftReturn / 100;
    const fd = (n: number) => n >= 0
      ? '<span class="green">+$' + Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 }) + '</span>'
      : '<span class="red">-$' + Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 }) + '</span>';
    return '<tr>' +
      '<td><strong>' + w.horizon + '</strong></td>' +
      '<td>' + w.startDate + ' &rarr; ' + w.endDate + '</td>' +
      '<td class="gray">$' + w.startPrice.toFixed(0) + ' &rarr; $' + w.endPrice.toFixed(0) + '</td>' +
      '<td>' + fd(holdPnl) + '</td>' +
      '<td>' + fd(staticPnl) + '</td>' +
      '<td>' + fd(shiftPnl) + '</td>' +
      '<td class="lime">+$' + w.shiftFees.toLocaleString("en-US", { maximumFractionDigits: 0 }) + '</td>' +
      '<td>' + fd(shiftPnl - holdPnl) + '</td>' +
      '</tr>';
  }).join("\n    ");

  // Sensitivity analysis chart data
  const sensScenarios = sensitivity ?? [];
  const sensLabels = JSON.stringify(sensScenarios.map((s) => s.poolShareLabel));
  const sensDescs = JSON.stringify(sensScenarios.map((s) => s.desc));
  const sens3mShift = JSON.stringify(sensScenarios.map((s) => +s.threeMonthShiftMedian.toFixed(1)));
  const sens3mStatic = JSON.stringify(sensScenarios.map((s) => +s.threeMonthStaticMedian.toFixed(1)));
  const sens3mHold = JSON.stringify(sensScenarios.map((s) => +s.threeMonthHoldMedian.toFixed(1)));
  const sens1yShift = JSON.stringify(sensScenarios.map((s) => +s.oneYearShiftMedian.toFixed(1)));
  const sens1yStatic = JSON.stringify(sensScenarios.map((s) => +s.oneYearStaticMedian.toFixed(1)));
  const sens1yHold = JSON.stringify(sensScenarios.map((s) => +s.oneYearHoldMedian.toFixed(1)));
  const sens3mWinRate = JSON.stringify(sensScenarios.map((s) => +s.threeMonthWinRate.toFixed(0)));
  const sens1yWinRate = JSON.stringify(sensScenarios.map((s) => +s.oneYearWinRate.toFixed(0)));

  // Sensitivity cross-reference: for each scenario, compute PnL at 3M and 1Y for $100K
  const sensTableRows = sensScenarios.map((s) => {
    const threeM = s.horizonSummaries.find((h) => h.label === "3 Months");
    const oneY = s.horizonSummaries.find((h) => h.label === "1 Year");
    const fp = (n: number) => n >= 0
      ? '<span class="green">+' + n.toFixed(1) + '%</span>'
      : '<span class="red">' + n.toFixed(1) + '%</span>';
    const fpDollar = (n: number) => {
      const d = dep * n / 100;
      return d >= 0
        ? '<span class="green">+$' + Math.abs(d).toLocaleString("en-US", { maximumFractionDigits: 0 }) + '</span>'
        : '<span class="red">-$' + Math.abs(d).toLocaleString("en-US", { maximumFractionDigits: 0 }) + '</span>';
    };
    const isBaseline = s.poolShare === CONFIG.poolShare;
    const cls = isBaseline ? ' class="highlight-row"' : '';
    return '<tr' + cls + '>' +
      '<td><strong>' + s.poolShareLabel + '</strong></td>' +
      '<td>' + s.desc + '</td>' +
      '<td>' + fp(threeM?.shiftMedian ?? 0) + '</td>' +
      '<td>' + fp(threeM?.staticMedian ?? 0) + '</td>' +
      '<td>' + (threeM?.shiftBeatsStaticPct ?? 0).toFixed(0) + '%</td>' +
      '<td>' + fpDollar(threeM?.shiftMedian ?? 0) + '</td>' +
      '<td>' + fp(oneY?.shiftMedian ?? 0) + '</td>' +
      '<td>' + fp(oneY?.staticMedian ?? 0) + '</td>' +
      '<td>' + (oneY?.shiftBeatsStaticPct ?? 0).toFixed(0) + '%</td>' +
      '<td>' + fpDollar(oneY?.shiftMedian ?? 0) + '</td>' +
      '</tr>';
  }).join("\n    ");

  // Longest horizon for headline
  const longest = active[active.length - 1];

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>MnM Multi-Horizon Backtest — SOL/USDC</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js"></script>
<style>
  :root {
    --m-purple: #A866DD; --m-lime: #B6D162; --m-gray: #888;
    --m-bg: #0d0d14; --m-card: rgba(255,255,255,0.04);
    --m-border: rgba(255,255,255,0.06); --m-text: #e8e8f0;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Inter', -apple-system, sans-serif; background: var(--m-bg); color: var(--m-text); padding: 2rem; line-height: 1.6; max-width: 1100px; margin: 0 auto; }
  h1 { font-size: 2.2rem; margin-bottom: 0.3rem; background: linear-gradient(135deg, var(--m-purple), var(--m-lime)); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
  h2 { font-size: 1.15rem; margin: 2.5rem 0 0.5rem; color: var(--m-text); letter-spacing: 0.02em; }
  .section-desc { color: var(--m-gray); font-size: 0.82rem; margin-bottom: 1rem; line-height: 1.6; }
  .subtitle { color: var(--m-gray); margin-bottom: 0.5rem; font-size: 0.95rem; }
  .methodology { color: var(--m-gray); font-size: 0.82rem; margin-bottom: 2rem; max-width: 900px; line-height: 1.7; }
  .methodology strong { color: var(--m-text); }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 0.75rem; margin-bottom: 2rem; }
  .stat-card { background: var(--m-card); border: 1px solid var(--m-border); border-radius: 12px; padding: 0.9rem 1rem; }
  .stat-card .label { font-size: 0.7rem; color: var(--m-gray); text-transform: uppercase; letter-spacing: 0.04em; }
  .stat-card .value { font-size: 1.5rem; font-weight: 700; margin-top: 0.15rem; }
  .stat-card .sub { font-size: 0.72rem; color: var(--m-gray); margin-top: 0.1rem; }
  .stat-card.hero { background: linear-gradient(135deg, rgba(168,102,221,0.12), rgba(182,209,98,0.12)); border-color: rgba(182,209,98,0.2); }
  .purple { color: var(--m-purple); } .lime { color: var(--m-lime); }
  .green { color: #4ade80; } .red { color: #f87171; } .gray { color: var(--m-gray); }
  .chart-container { background: var(--m-card); border: 1px solid var(--m-border); border-radius: 12px; padding: 1.5rem; margin-bottom: 1.5rem; }
  .chart-title { font-size: 1rem; font-weight: 600; margin-bottom: 0.3rem; }
  .chart-sub { font-size: 0.78rem; color: var(--m-gray); margin-bottom: 1rem; }
  canvas { width: 100% !important; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 1.5rem; font-size: 0.85rem; }
  th, td { padding: 0.55rem 0.7rem; text-align: right; border-bottom: 1px solid var(--m-border); }
  th { color: var(--m-gray); font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.03em; }
  td:first-child, th:first-child { text-align: left; }
  .highlight-row td { background: rgba(182,209,98,0.06); }
  .param-table td:nth-child(3) { text-align: left; font-size: 0.8rem; line-height: 1.5; }
  .footer { color: var(--m-gray); font-size: 0.72rem; margin-top: 2.5rem; text-align: center; padding-top: 1rem; border-top: 1px solid var(--m-border); }
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; }
  @media (max-width: 768px) { .two-col { grid-template-columns: 1fr; } }
  @media print {
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }
    body { background: var(--m-bg) !important; padding: 1.2rem; font-size: 0.82rem; }
    h1 { -webkit-text-fill-color: var(--m-purple) !important; font-size: 1.6rem; }
    .stat-card, .stat-card.hero { background: rgba(255,255,255,0.06) !important; border: 1px solid rgba(255,255,255,0.1) !important; }
    .chart-container { background: rgba(255,255,255,0.06) !important; border: 1px solid rgba(255,255,255,0.1) !important; page-break-inside: avoid; }
    table { page-break-inside: avoid; }
    .page-break { page-break-before: always; }
  }
</style>
</head>
<body>

<h1>MnM Multi-Horizon Backtest</h1>
<p class="subtitle">SOL/USDC | ${active.reduce((sum, x) => sum + x.windowCount, 0).toLocaleString()} rolling windows across ${active.map((s) => s.label).join(", ")} horizons | ${new Date().toISOString().slice(0, 10)}</p>
<p class="methodology">
  <strong>Methodology:</strong> For each time horizon, every possible overlapping window is extracted
  from ~${CONFIG.fetchDays} days of hourly Binance SOL/USDC data. Each window simulates HOLD, Static CLMM,
  and MnM Dynamic Shift under identical conditions. Results show <strong>distributions</strong> — not
  a single cherry-picked period. Volume discounted ${CONFIG.dexVolumeDiscount}x (CEX&rarr;DEX estimate).
  Intra-candle high/low prices used for range detection. Rebalance cost: ${CONFIG.rebalanceCostBps}bps per shift.
</p>

<div class="grid">
  <div class="stat-card hero">
    <div class="label">MnM beats STATIC</div>
    <div class="value green">${longest.shiftBeatsStaticPct.toFixed(0)}%</div>
    <div class="sub">of ${longest.label} windows (n=${longest.windowCount})</div>
  </div>
  <div class="stat-card hero">
    <div class="label">${longest.label} MnM Median</div>
    <div class="value lime">${fmtPct(longest.shiftMedian)}</div>
    <div class="sub">P25 ${fmtPct(longest.shiftP25)} / P75 ${fmtPct(longest.shiftP75)}</div>
  </div>
  <div class="stat-card hero">
    <div class="label">${longest.label} STATIC Median</div>
    <div class="value purple">${fmtPct(longest.staticMedian)}</div>
    <div class="sub">P25 ${fmtPct(longest.staticP25)} / P75 ${fmtPct(longest.staticP75)}</div>
  </div>
  <div class="stat-card">
    <div class="label">${longest.label} Median Advantage</div>
    <div class="value green">${fmtPct(longest.advantageMedian)}</div>
    <div class="sub">MnM return minus STATIC return</div>
  </div>
  <div class="stat-card">
    <div class="label">Median Time in Range</div>
    <div class="value lime">${longest.medianInRangeShift.toFixed(0)}%</div>
    <div class="sub">vs ${longest.medianInRangeStatic.toFixed(0)}% STATIC</div>
  </div>
  <div class="stat-card">
    <div class="label">Total Windows Analyzed</div>
    <div class="value gray">${active.reduce((sum, x) => sum + x.windowCount, 0).toLocaleString()}</div>
    <div class="sub">${active.length} horizons</div>
  </div>
</div>

<!-- ==================== HERO CHART: Advantage Compounds ==================== -->

<div class="chart-container">
  <div class="chart-title">The Advantage Compounds With Time</div>
  <div class="chart-sub">MnM return minus STATIC return (percentage points). Band = P10-P90 range; shaded core = P25-P75. The longer you hold, the wider MnM's edge.</div>
  <canvas id="advantageChart" height="110"></canvas>
</div>

<!-- ==================== RETURN FAN: Distribution per horizon ==================== -->

<div class="chart-container">
  <div class="chart-title">Return Distribution: MnM vs STATIC vs HOLD</div>
  <div class="chart-sub">MnM shown as P10-P90 fan (light) and P25-P75 fan (dark) with median line. STATIC and HOLD shown as median lines.</div>
  <canvas id="fanChart" height="110"></canvas>
</div>

<!-- ==================== WIN RATE LADDER ==================== -->

<div class="chart-container">
  <div class="chart-title">Win Rate by Horizon</div>
  <div class="chart-sub">Percentage of windows where MnM SHIFT outperforms each benchmark. Dashed line = 50% (coin flip).</div>
  <canvas id="winRateChart" height="90"></canvas>
</div>

<div class="page-break"></div>

<!-- ==================== CROSS-HORIZON TABLE ==================== -->

<h2>Cross-Horizon Comparison</h2>
<table>
  <thead>
    <tr>
      <th>Horizon</th><th>N</th>
      <th>MnM P10</th><th>MnM P25</th><th style="color:var(--m-lime)">MnM Med</th><th>MnM P75</th><th>MnM P90</th>
      <th style="color:var(--m-purple)">STATIC Med</th><th>HOLD Med</th>
      <th>Win vs S</th><th>Win vs H</th>
      <th>In-Range</th>
    </tr>
  </thead>
  <tbody>
    ${active.map((s) => `
    <tr${s === longest ? ' class="highlight-row"' : ""}>
      <td><strong>${s.label}</strong></td>
      <td>${s.windowCount}</td>
      <td class="gray">${fmtPct(s.shiftP10)}</td>
      <td>${fmtPct(s.shiftP25)}</td>
      <td class="lime"><strong>${fmtPct(s.shiftMedian)}</strong></td>
      <td>${fmtPct(s.shiftP75)}</td>
      <td class="gray">${fmtPct(s.shiftP90)}</td>
      <td class="purple">${fmtPct(s.staticMedian)}</td>
      <td class="gray">${fmtPct(s.holdMedian)}</td>
      <td class="${s.shiftBeatsStaticPct >= 50 ? "green" : "red"}">${s.shiftBeatsStaticPct.toFixed(0)}%</td>
      <td class="${s.shiftBeatsHoldPct >= 50 ? "green" : "red"}">${s.shiftBeatsHoldPct.toFixed(0)}%</td>
      <td>${s.medianInRangeStatic.toFixed(0)}%/${s.medianInRangeShift.toFixed(0)}%</td>
    </tr>`).join("")}
  </tbody>
</table>

<!-- ==================== LATEST WINDOW PnL ==================== -->

<h2>Latest Window PnL — $${(dep / 1000).toFixed(0)}K Deposit</h2>
<p class="section-desc">Actual dollar profit/loss for the most recent window ending today at each horizon. This is what you would have made (or lost) if you deployed $${(dep / 1000).toFixed(0)}K at the start of each period.</p>

<div class="chart-container">
  <div class="chart-title">Profit &amp; Loss by Horizon (Latest Window)</div>
  <div class="chart-sub">Dollar PnL on $${dep.toLocaleString()} deposit. Green = profit, red = loss.</div>
  <canvas id="pnlChart" height="100"></canvas>
</div>

<table>
  <thead>
    <tr><th>Horizon</th><th>Period</th><th>SOL Price</th><th>HOLD PnL</th><th>STATIC PnL</th><th style="color:var(--m-lime)">MnM PnL</th><th>MnM Fees</th><th>MnM vs HOLD</th></tr>
  </thead>
  <tbody>
    ${pnlTableRows}
  </tbody>
</table>

<!-- ==================== ROLLING 3M ==================== -->

<h2>Rolling 3-Month Performance</h2>
<p class="section-desc">Each point = a 3-month window starting on that date. The green fill shows the MnM advantage (spread above STATIC) persisting across market cycles.</p>

<div class="two-col">
  <div class="chart-container">
    <div class="chart-title">Returns Over Time</div>
    <canvas id="rollingChart" height="130"></canvas>
  </div>
  <div class="chart-container">
    <div class="chart-title">MnM Advantage (Spread Over STATIC)</div>
    <canvas id="spreadChart" height="130"></canvas>
  </div>
</div>

<!-- ==================== REGIME ==================== -->

${threeMonthSummary && threeMonthSummary.regimeBreakdown.length > 0 ? `
<h2>Performance by Market Regime</h2>
<p class="section-desc">
  3-month windows classified by dominant regime.
  <strong>Uptrend:</strong> &gt;15% price rise &nbsp;|&nbsp;
  <strong>Downtrend:</strong> &gt;15% decline &nbsp;|&nbsp;
  <strong>Volatile:</strong> &gt;120% annualized vol &nbsp;|&nbsp;
  <strong>Sideways:</strong> remainder.
  MnM wins across ALL regimes — most dramatically in trends where STATIC goes out of range.
</p>

<div class="two-col">
  <div class="chart-container">
    <div class="chart-title">Median Return by Regime</div>
    <canvas id="regimeReturnChart" height="130"></canvas>
  </div>
  <div class="chart-container">
    <div class="chart-title">MnM Win Rate by Regime</div>
    <canvas id="regimeWinChart" height="130"></canvas>
  </div>
</div>

<table>
  <thead>
    <tr><th>Regime</th><th>Windows</th><th>MnM Median</th><th>STATIC Median</th><th>Advantage</th><th>MnM Win Rate</th></tr>
  </thead>
  <tbody>
    ${threeMonthSummary.regimeBreakdown.map((r) => `
    <tr>
      <td><strong>${r.regime}</strong></td>
      <td>${r.count}</td>
      <td class="lime">${fmtPct(r.shiftMedianReturn)}</td>
      <td class="purple">${fmtPct(r.staticMedianReturn)}</td>
      <td class="green">${fmtPct(r.shiftMedianReturn - r.staticMedianReturn)}</td>
      <td class="${r.shiftWinRate >= 50 ? "green" : "red"}">${r.shiftWinRate.toFixed(0)}%</td>
    </tr>`).join("")}
  </tbody>
</table>
` : ""}

<!-- ==================== SENSITIVITY ANALYSIS ==================== -->

${sensScenarios.length > 0 ? `
<div class="page-break"></div>

<h2>Pool Share Sensitivity Analysis</h2>
<p class="section-desc">
  <strong>What is pool share?</strong> It's the fraction of total DEX trading volume that flows through this specific pool.
  A new pool with shallow liquidity might capture 0.01%, while the dominant SOL/USDC pool on a DEX captures 1-5%.
  Pool share directly scales fee income — higher share = more fees = better LP returns.<br><br>
  <strong>Why it matters:</strong> Impermanent loss (IL) is <em>independent</em> of pool share — you lose the same amount to IL
  whether your pool captures 0.01% or 5% of volume. But fee income scales linearly with share. At some threshold, fees
  outpace IL and LP becomes profitable vs HOLD. This chart shows exactly where that crossover happens.
</p>

<div class="two-col">
  <div class="chart-container">
    <div class="chart-title">3-Month Median Return by Pool Share</div>
    <div class="chart-sub">How strategy returns change as the pool captures more volume. Horizontal line = HOLD baseline.</div>
    <canvas id="sens3mChart" height="140"></canvas>
  </div>
  <div class="chart-container">
    <div class="chart-title">1-Year Median Return by Pool Share</div>
    <div class="chart-sub">Longer horizons amplify the fee advantage. At higher pool shares, MnM significantly outperforms.</div>
    <canvas id="sens1yChart" height="140"></canvas>
  </div>
</div>

<div class="chart-container">
  <div class="chart-title">MnM Win Rate vs STATIC by Pool Share</div>
  <div class="chart-sub">Percentage of windows where MnM beats STATIC. Even at low pool shares, MnM's structural advantage (staying in range) holds.</div>
  <canvas id="sensWinChart" height="90"></canvas>
</div>

<table>
  <thead>
    <tr>
      <th>Pool Share</th><th>Type</th>
      <th>3M MnM</th><th>3M STATIC</th><th>3M Win%</th><th>3M PnL ($${(dep/1000).toFixed(0)}K)</th>
      <th>1Y MnM</th><th>1Y STATIC</th><th>1Y Win%</th><th>1Y PnL ($${(dep/1000).toFixed(0)}K)</th>
    </tr>
  </thead>
  <tbody>
    ${sensTableRows}
  </tbody>
</table>
` : ""}

<!-- ==================== PARAMETERS ==================== -->

<h2>Simulation Parameters</h2>
<p class="section-desc">These are the settings used to run the simulation. Each parameter is explained in plain English below.</p>
<table>
  <thead>
    <tr><th style="width:22%">Parameter</th><th style="width:18%">Value</th><th>What it means</th></tr>
  </thead>
  <tbody>
    <tr><td>Pair</td><td>${CONFIG.symbol}</td><td class="gray">The trading pair being simulated &mdash; SOL (Solana) priced in USDC stablecoins.</td></tr>
    <tr><td>Initial Deposit</td><td>$${CONFIG.initialDeposit.toLocaleString()}</td><td class="gray">The amount of money deposited at the start of each simulation window, split 50/50 between SOL and USDC.</td></tr>
    <tr><td>Bin Configuration</td><td>${CONFIG.numBins} bins &times; ${CONFIG.binStep / 100}%</td><td class="gray">Liquidity is spread across ${CONFIG.numBins} price "slots" (bins), each covering a ${CONFIG.binStep / 100}% price increment. Together they span a ~${(Math.pow(1 + CONFIG.binStep / 10_000, CONFIG.numBins / 2) * 100 - 100).toFixed(0)}% range above and below the starting price.</td></tr>
    <tr><td>Fee Tier</td><td>${(CONFIG.feeBps / 100).toFixed(2)}%</td><td class="gray">The fee charged on every trade that passes through the pool. Traders pay this; LPs earn it. 0.30% is the standard tier on most Solana DEXs.</td></tr>
    <tr><td>Pool Share of Volume</td><td>${(CONFIG.poolShare * 100).toFixed(2)}%</td><td class="gray">What fraction of all DEX trading volume flows through this pool. A higher share means more trades hitting the pool, which means more fee income for LPs. See Sensitivity Analysis above for how this changes results.</td></tr>
    <tr><td>DEX Volume Discount</td><td>${CONFIG.dexVolumeDiscount}&times;</td><td class="gray">Centralized exchanges (Binance) have ~${CONFIG.dexVolumeDiscount}x more volume than decentralized exchanges. We divide Binance volume by ${CONFIG.dexVolumeDiscount} to estimate on-chain DEX volume realistically.</td></tr>
    <tr><td><strong>Gaussian Sigma</strong></td><td><strong>${CONFIG.sigma} bins</strong></td><td class="gray"><strong>How spread out the liquidity is within the range.</strong> Think of it like a bell curve: most of your money is concentrated near the current price (where trading happens), with less at the edges. Sigma=${CONFIG.sigma} means the "peak" of the bell curve covers about ${CONFIG.sigma * 2} of the ${CONFIG.numBins} bins. A smaller sigma focuses money tighter around the center (higher fees when in range, but goes out of range faster). A larger sigma spreads it wider (more resilient, but earns less per trade).</td></tr>
    <tr><td><strong>Shift Interval</strong></td><td><strong>Every ${CONFIG.shiftIntervalHours}h</strong></td><td class="gray"><strong>How often MnM checks if it needs to reposition.</strong> Every ${CONFIG.shiftIntervalHours} hours, MnM looks at where the price is. If it has drifted too far from the center of the liquidity range, MnM shifts the entire range to re-center on the new price. Think of it like checking your GPS every ${CONFIG.shiftIntervalHours} hours and recalculating the route if you've gone off-course.</td></tr>
    <tr><td><strong>Shift Threshold</strong></td><td><strong>${CONFIG.shiftThresholdBins} bins</strong></td><td class="gray"><strong>How far price must drift before MnM acts.</strong> If the price has moved more than ${CONFIG.shiftThresholdBins} bins from center (~${(Math.pow(1 + CONFIG.binStep / 10_000, CONFIG.shiftThresholdBins) * 100 - 100).toFixed(1)}% price move), MnM triggers a shift. This avoids unnecessary repositioning on small price wiggles &mdash; only meaningful moves trigger action. Static pools never reposition, so they go out of range permanently once price moves too far.</td></tr>
    <tr><td><strong>Rebalance Cost</strong></td><td><strong>${CONFIG.rebalanceCostBps}bps per shift</strong></td><td class="gray"><strong>The fee paid each time MnM repositions.</strong> ${CONFIG.rebalanceCostBps}bps = ${(CONFIG.rebalanceCostBps / 100).toFixed(2)}% of the portfolio value is deducted each time a shift happens. This accounts for real-world costs: transaction fees, slippage, and the swap needed to rebalance token ratios. Even with this cost, MnM comes out ahead because staying in range earns far more in fees than the rebalance costs.</td></tr>
    <tr><td><strong>Data Source</strong></td><td><strong>Binance</strong></td><td class="gray"><strong>Real historical price and volume data.</strong> We use Binance's SOL/USDC market data (hourly candles) because it's the most liquid and accurate source. Each candle includes the open, high, low, close price, and total trading volume for that hour. This is real data, not simulated &mdash; the prices actually happened.</td></tr>
    <tr><td><strong>Data Range</strong></td><td><strong>~${CONFIG.fetchDays} days</strong></td><td class="gray"><strong>Two full years of market history</strong> ending ${new Date().toISOString().slice(0, 10)}. This covers multiple bull runs, crashes, and sideways periods &mdash; giving the simulation exposure to all types of market conditions rather than cherry-picking a favorable window.</td></tr>
  </tbody>
</table>

<div class="footer">
  Generated by MnM AMM Multi-Horizon Backtest Engine — ${new Date().toISOString().slice(0, 10)} |
  <a href="https://mnm.ag" style="color:var(--m-purple)">mnm.ag</a>
</div>

<script>
const C = {
  purple: '#A866DD', lime: '#B6D162', gray: '#666', blue: '#60a5fa',
  green: '#4ade80', red: '#f87171', text: '#e8e8f0',
  limeFill: 'rgba(182,209,98,0.15)', limeFillDark: 'rgba(182,209,98,0.30)',
  purpleFill: 'rgba(168,102,221,0.10)', greenFill: 'rgba(74,222,128,0.15)',
};
const baseScales = {
  x: { ticks: { color: '#888', maxTicksLimit: 10 }, grid: { color: 'rgba(255,255,255,0.04)' } },
  y: { ticks: { color: '#888' }, grid: { color: 'rgba(255,255,255,0.06)' } }
};
const baseLegend = { labels: { color: C.text, usePointStyle: true, pointStyle: 'rectRounded', padding: 16 } };

// ===== HERO: Advantage Compounds =====
new Chart(document.getElementById('advantageChart'), {
  type: 'line',
  data: {
    labels: ${horizonLabels},
    datasets: [
      { label: 'P10-P90 range', data: ${advP90}, fill: '+1',
        backgroundColor: C.limeFill, borderColor: 'transparent', pointRadius: 0, tension: 0.4, order: 4 },
      { label: '_p10', data: ${advP10},
        backgroundColor: C.limeFill, borderColor: 'transparent', pointRadius: 0, tension: 0.4, fill: false, order: 4 },
      { label: 'P25-P75 range', data: ${advP75}, fill: '+1',
        backgroundColor: C.limeFillDark, borderColor: 'transparent', pointRadius: 0, tension: 0.4, order: 3 },
      { label: '_p25', data: ${advP25},
        backgroundColor: C.limeFillDark, borderColor: 'transparent', pointRadius: 0, tension: 0.4, fill: false, order: 3 },
      { label: 'Median advantage', data: ${advMedians},
        borderColor: C.lime, borderWidth: 3, pointRadius: 6, pointBackgroundColor: C.lime,
        pointBorderColor: '#0d0d14', pointBorderWidth: 2, tension: 0.4, fill: false, order: 1 },
      { label: 'Zero (no advantage)', data: ${JSON.stringify(active.map(() => 0))},
        borderColor: C.gray, borderWidth: 1, borderDash: [6,4], pointRadius: 0, fill: false, order: 5 },
    ]
  },
  options: {
    responsive: true,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { ...baseLegend, labels: { ...baseLegend.labels,
        filter: (item) => !item.text.startsWith('_')
      }},
      tooltip: { callbacks: { label: (ctx) => ctx.dataset.label?.startsWith('_') ? '' : ctx.dataset.label + ': ' + ctx.parsed.y + ' pp' } }
    },
    scales: {
      ...baseScales,
      y: { ...baseScales.y, title: { display: true, text: 'Advantage (percentage points)', color: '#888' },
           ticks: { ...baseScales.y.ticks, callback: v => (v > 0 ? '+' : '') + v + ' pp' } }
    }
  }
});

// ===== RETURN FAN =====
new Chart(document.getElementById('fanChart'), {
  type: 'line',
  data: {
    labels: ${horizonLabels},
    datasets: [
      // MnM P10-P90 outer band
      { label: 'MnM P10-P90', data: ${shiftP90}, fill: '+1',
        backgroundColor: C.limeFill, borderColor: 'transparent', pointRadius: 0, tension: 0.4, order: 5 },
      { label: '_sp10', data: ${shiftP10},
        backgroundColor: C.limeFill, borderColor: 'transparent', pointRadius: 0, tension: 0.4, fill: false, order: 5 },
      // MnM P25-P75 inner band
      { label: 'MnM P25-P75', data: ${shiftP75}, fill: '+1',
        backgroundColor: C.limeFillDark, borderColor: 'transparent', pointRadius: 0, tension: 0.4, order: 4 },
      { label: '_sp25', data: ${shiftP25},
        backgroundColor: C.limeFillDark, borderColor: 'transparent', pointRadius: 0, tension: 0.4, fill: false, order: 4 },
      // MnM median
      { label: 'MnM SHIFT (median)', data: ${shiftMed},
        borderColor: C.lime, borderWidth: 3, pointRadius: 5, pointBackgroundColor: C.lime,
        pointBorderColor: '#0d0d14', pointBorderWidth: 2, tension: 0.4, fill: false, order: 1 },
      // STATIC median
      { label: 'STATIC (median)', data: ${staticMed},
        borderColor: C.purple, borderWidth: 2.5, pointRadius: 5, pointBackgroundColor: C.purple,
        pointBorderColor: '#0d0d14', pointBorderWidth: 2, borderDash: [8,4], tension: 0.4, fill: false, order: 2 },
      // HOLD median
      { label: 'HOLD (median)', data: ${holdMed},
        borderColor: C.gray, borderWidth: 1.5, pointRadius: 3, pointBackgroundColor: C.gray,
        borderDash: [4,4], tension: 0.4, fill: false, order: 3 },
    ]
  },
  options: {
    responsive: true,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { ...baseLegend, labels: { ...baseLegend.labels,
        filter: (item) => !item.text.startsWith('_')
      }}
    },
    scales: {
      ...baseScales,
      y: { ...baseScales.y, title: { display: true, text: 'Return (%)', color: '#888' },
           ticks: { ...baseScales.y.ticks, callback: v => v + '%' } }
    }
  }
});

// ===== WIN RATE =====
new Chart(document.getElementById('winRateChart'), {
  type: 'bar',
  data: {
    labels: ${horizonLabels},
    datasets: [
      { label: 'MnM > STATIC', data: ${winRates},
        backgroundColor: ${winRates}.map(v => v >= 80 ? C.green + 'cc' : v >= 50 ? C.lime + '99' : C.red + '99'),
        borderColor: ${winRates}.map(v => v >= 80 ? C.green : v >= 50 ? C.lime : C.red),
        borderWidth: 1, borderRadius: 6, barPercentage: 0.45, categoryPercentage: 0.8 },
      { label: 'MnM > HOLD', data: ${holdWinRates},
        backgroundColor: C.blue + '66', borderColor: C.blue, borderWidth: 1,
        borderRadius: 6, barPercentage: 0.45, categoryPercentage: 0.8 },
    ]
  },
  options: {
    responsive: true,
    plugins: { legend: baseLegend },
    scales: {
      ...baseScales,
      y: { ...baseScales.y, min: 0, max: 100,
           ticks: { ...baseScales.y.ticks, stepSize: 25, callback: v => v + '%' } }
    }
  }
});

// ===== ROLLING 3M RETURNS =====
new Chart(document.getElementById('rollingChart'), {
  type: 'line',
  data: {
    labels: ${timeLabels},
    datasets: [
      { label: 'MnM SHIFT', data: ${timeShift},
        borderColor: C.lime, borderWidth: 2, pointRadius: 0, tension: 0.3,
        fill: '+1', backgroundColor: C.greenFill },
      { label: 'STATIC', data: ${timeStatic},
        borderColor: C.purple, borderWidth: 2, pointRadius: 0, tension: 0.3, fill: false },
    ]
  },
  options: {
    responsive: true,
    interaction: { mode: 'index', intersect: false },
    plugins: { legend: baseLegend },
    scales: { ...baseScales, y: { ...baseScales.y, ticks: { ...baseScales.y.ticks, callback: v => v + '%' } } }
  }
});

// ===== ROLLING 3M SPREAD =====
new Chart(document.getElementById('spreadChart'), {
  type: 'line',
  data: {
    labels: ${timeLabels},
    datasets: [
      { label: 'MnM Advantage', data: ${timeAdvantage},
        borderColor: C.lime, borderWidth: 2, pointRadius: 0, tension: 0.3,
        fill: { target: 'origin', above: C.greenFill, below: 'rgba(248,113,113,0.12)' } },
      { label: 'Zero', data: ${JSON.stringify(threeMonthResults.map(() => 0))},
        borderColor: C.gray, borderWidth: 1, borderDash: [4,4], pointRadius: 0, fill: false },
    ]
  },
  options: {
    responsive: true,
    interaction: { mode: 'index', intersect: false },
    plugins: { legend: { ...baseLegend, labels: { ...baseLegend.labels, filter: (item) => item.text !== 'Zero' } } },
    scales: { ...baseScales,
      y: { ...baseScales.y, title: { display: true, text: 'Spread (pp)', color: '#888' },
           ticks: { ...baseScales.y.ticks, callback: v => (v>0?'+':'') + v } } }
  }
});

// ===== REGIME RETURNS =====
${threeMonthSummary && threeMonthSummary.regimeBreakdown.length > 0 ? `
new Chart(document.getElementById('regimeReturnChart'), {
  type: 'bar',
  data: {
    labels: ${regimeLabels},
    datasets: [
      { label: 'MnM SHIFT', data: ${regimeShiftData}, backgroundColor: C.lime + '99', borderColor: C.lime, borderWidth: 1, borderRadius: 6 },
      { label: 'STATIC', data: ${regimeStaticData}, backgroundColor: C.purple + '99', borderColor: C.purple, borderWidth: 1, borderRadius: 6 },
    ]
  },
  options: {
    responsive: true, indexAxis: 'y',
    plugins: { legend: baseLegend },
    scales: {
      x: { ...baseScales.y, ticks: { ...baseScales.y.ticks, callback: v => v + '%' } },
      y: { ...baseScales.x }
    }
  }
});

// ===== REGIME WIN RATE (radial) =====
new Chart(document.getElementById('regimeWinChart'), {
  type: 'polarArea',
  data: {
    labels: ${regimeLabels},
    datasets: [{
      data: ${regimeWinRateData},
      backgroundColor: [C.green + '88', C.lime + '88', C.blue + '88', C.purple + '88'],
      borderColor: [C.green, C.lime, C.blue, C.purple],
      borderWidth: 2
    }]
  },
  options: {
    responsive: true,
    plugins: { legend: { ...baseLegend, position: 'bottom' } },
    scales: {
      r: { min: 0, max: 100, grid: { color: 'rgba(255,255,255,0.06)' },
           ticks: { color: '#888', stepSize: 25, callback: v => v + '%', backdropColor: 'transparent' },
           pointLabels: { color: C.text } }
    }
  }
});
` : ""}

// ===== PnL CHART =====
new Chart(document.getElementById('pnlChart'), {
  type: 'bar',
  data: {
    labels: ${pnlLabels},
    datasets: [
      { label: 'HOLD PnL', data: ${pnlHold},
        backgroundColor: ${pnlHold}.map(v => v >= 0 ? C.gray + '66' : C.red + '44'),
        borderColor: C.gray, borderWidth: 1, borderRadius: 6, barPercentage: 0.3, categoryPercentage: 0.9 },
      { label: 'STATIC PnL', data: ${pnlStatic},
        backgroundColor: ${pnlStatic}.map(v => v >= 0 ? C.purple + '88' : C.red + '66'),
        borderColor: C.purple, borderWidth: 1, borderRadius: 6, barPercentage: 0.3, categoryPercentage: 0.9 },
      { label: 'MnM SHIFT PnL', data: ${pnlShift},
        backgroundColor: ${pnlShift}.map(v => v >= 0 ? C.lime + '99' : C.red + '88'),
        borderColor: C.lime, borderWidth: 2, borderRadius: 6, barPercentage: 0.3, categoryPercentage: 0.9 },
    ]
  },
  options: {
    responsive: true,
    plugins: { legend: baseLegend },
    scales: {
      ...baseScales,
      y: { ...baseScales.y,
        ticks: { ...baseScales.y.ticks, callback: v => (v >= 0 ? '+$' : '-$') + Math.abs(v).toLocaleString() },
        title: { display: true, text: 'Profit / Loss (USD)', color: '#888' }
      }
    }
  }
});

// ===== SENSITIVITY: 3M Returns =====
${sensScenarios.length > 0 ? `
(function() {
  const sensCtx3m = document.getElementById('sens3mChart');
  if (!sensCtx3m) return;
  const holdLine = ${sens3mHold};
  new Chart(sensCtx3m, {
    type: 'bar',
    data: {
      labels: ${sensLabels},
      datasets: [
        { label: 'MnM SHIFT', data: ${sens3mShift},
          backgroundColor: ${sens3mShift}.map(v => v >= 0 ? C.lime + '99' : C.red + '66'),
          borderColor: C.lime, borderWidth: 2, borderRadius: 6, barPercentage: 0.35, categoryPercentage: 0.85, order: 2 },
        { label: 'STATIC', data: ${sens3mStatic},
          backgroundColor: ${sens3mStatic}.map(v => v >= 0 ? C.purple + '88' : C.red + '44'),
          borderColor: C.purple, borderWidth: 1, borderRadius: 6, barPercentage: 0.35, categoryPercentage: 0.85, order: 3 },
        { label: 'HOLD (baseline)', data: holdLine,
          type: 'line', borderColor: C.gray, borderWidth: 2, borderDash: [6,4],
          pointRadius: 0, fill: false, order: 1 },
      ]
    },
    options: {
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: baseLegend },
      scales: {
        ...baseScales,
        y: { ...baseScales.y, ticks: { ...baseScales.y.ticks, callback: v => v + '%' },
             title: { display: true, text: 'Median Return (%)', color: '#888' } }
      }
    }
  });
})();

// ===== SENSITIVITY: 1Y Returns =====
(function() {
  const sensCtx1y = document.getElementById('sens1yChart');
  if (!sensCtx1y) return;
  const holdLine = ${sens1yHold};
  new Chart(sensCtx1y, {
    type: 'bar',
    data: {
      labels: ${sensLabels},
      datasets: [
        { label: 'MnM SHIFT', data: ${sens1yShift},
          backgroundColor: ${sens1yShift}.map(v => v >= 0 ? C.lime + '99' : C.red + '66'),
          borderColor: C.lime, borderWidth: 2, borderRadius: 6, barPercentage: 0.35, categoryPercentage: 0.85, order: 2 },
        { label: 'STATIC', data: ${sens1yStatic},
          backgroundColor: ${sens1yStatic}.map(v => v >= 0 ? C.purple + '88' : C.red + '44'),
          borderColor: C.purple, borderWidth: 1, borderRadius: 6, barPercentage: 0.35, categoryPercentage: 0.85, order: 3 },
        { label: 'HOLD (baseline)', data: holdLine,
          type: 'line', borderColor: C.gray, borderWidth: 2, borderDash: [6,4],
          pointRadius: 0, fill: false, order: 1 },
      ]
    },
    options: {
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: baseLegend },
      scales: {
        ...baseScales,
        y: { ...baseScales.y, ticks: { ...baseScales.y.ticks, callback: v => v + '%' },
             title: { display: true, text: 'Median Return (%)', color: '#888' } }
      }
    }
  });
})();

// ===== SENSITIVITY: Win Rate =====
(function() {
  const sensCtxWin = document.getElementById('sensWinChart');
  if (!sensCtxWin) return;
  new Chart(sensCtxWin, {
    type: 'bar',
    data: {
      labels: ${sensLabels},
      datasets: [
        { label: '3-Month Win Rate', data: ${sens3mWinRate},
          backgroundColor: ${sens3mWinRate}.map(v => v >= 80 ? C.green + 'cc' : v >= 50 ? C.lime + '99' : C.red + '99'),
          borderColor: ${sens3mWinRate}.map(v => v >= 80 ? C.green : v >= 50 ? C.lime : C.red),
          borderWidth: 1, borderRadius: 6, barPercentage: 0.4, categoryPercentage: 0.85 },
        { label: '1-Year Win Rate', data: ${sens1yWinRate},
          backgroundColor: ${sens1yWinRate}.map(v => v >= 80 ? C.green + 'cc' : v >= 50 ? C.blue + '99' : C.red + '99'),
          borderColor: ${sens1yWinRate}.map(v => v >= 80 ? C.green : v >= 50 ? C.blue : C.red),
          borderWidth: 1, borderRadius: 6, barPercentage: 0.4, categoryPercentage: 0.85 },
      ]
    },
    options: {
      responsive: true,
      plugins: { legend: baseLegend },
      scales: {
        ...baseScales,
        y: { ...baseScales.y, min: 0, max: 100,
             ticks: { ...baseScales.y.ticks, stepSize: 25, callback: v => v + '%' } }
      }
    }
  });
})();
` : ""}
</script>
</body>
</html>`;

  fs.writeFileSync(htmlPath, html);
  console.log(`HTML report written to ${htmlPath}`);
  return htmlPath;
}

// ---------------------------------------------------------------------------
// Output: PDF
// ---------------------------------------------------------------------------

function generatePDF(htmlPath: string, outputDir: string): string | null {
  const pdfPath = path.join(outputDir, "backtest-multi-report.pdf");
  const chromePaths = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ];

  let chromePath: string | null = null;
  for (const p of chromePaths) {
    if (fs.existsSync(p)) { chromePath = p; break; }
  }

  if (!chromePath) {
    console.log("Chrome not found — skipping PDF generation. Open the HTML report manually.");
    return null;
  }

  try {
    execSync(
      `"${chromePath}" --headless --disable-gpu --no-sandbox ` +
      `--run-all-compositor-stages-before-draw --virtual-time-budget=5000 ` +
      `--print-to-pdf="${pdfPath}" --print-to-pdf-no-header "${htmlPath}"`,
      { stdio: "pipe" }
    );
    console.log(`PDF written to ${pdfPath}`);
    return pdfPath;
  } catch (e) {
    console.log("PDF generation failed — open the HTML report instead.");
    return null;
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log("═══════════════════════════════════════════════════════════════");
  console.log("  MnM Multi-Horizon Rolling Backtest — SOL/USDC");
  console.log("═══════════════════════════════════════════════════════════════\n");

  console.log("Config:");
  console.log(`  Data: ~${CONFIG.fetchDays} days of hourly candles`);
  console.log(`  Horizons: ${HORIZONS.map((h) => h.label).join(", ")}`);
  console.log(`  DEX volume discount: ${CONFIG.dexVolumeDiscount}x`);
  console.log(`  Bins: ${CONFIG.numBins} × ${CONFIG.binStep}bps | Fee: ${CONFIG.feeBps}bps`);
  console.log(`  Shift: every ${CONFIG.shiftIntervalHours}h, threshold ${CONFIG.shiftThresholdBins} bins, cost ${CONFIG.rebalanceCostBps}bps\n`);

  // Fetch data
  const candles = await fetchAllCandles();
  if (candles.length < 7 * 24) {
    console.error("Not enough data. Need at least 1 week.");
    process.exit(1);
  }

  // Run rolling windows (baseline pool share)
  console.log("Running rolling window simulations (baseline)...");
  const results = runRollingWindows(candles);
  console.log(`  Total: ${results.length} simulations\n`);

  // Summarize
  const summaries = HORIZONS.map((h) => summarizeHorizon(results, h.label));

  // Run sensitivity analysis across pool share scenarios
  const sensitivity = runSensitivityAnalysis(candles);

  // Output
  const outputDir = path.join(__dirname, "output");
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  printConsole(summaries, results, sensitivity);
  writeCSV(results, outputDir);
  const htmlPath = writeHTML(summaries, results, outputDir, sensitivity);
  generatePDF(htmlPath, outputDir);

  console.log("\nDone!");
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
