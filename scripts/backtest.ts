/// <reference types="node" />
/**
 * Backtesting Simulation: MnM Dynamic Shifting vs Static CLMM
 *
 * Simulates 90 days of SOL/USDC price action across three strategies
 * using real Binance historical data:
 *   1. HOLD — buy and hold baseline
 *   2. STATIC — Meteora-style static concentrated liquidity (never repositions)
 *   3. MnM SHIFT — dynamic bin shifting (re-centers when price drifts)
 *
 * Outputs: stdout summary table, CSV, branded HTML report with charts.
 *
 * Usage: npx ts-node scripts/backtest.ts
 */

import * as https from "https";
import * as fs from "fs";
import * as path from "path";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const CONFIG = {
  symbol: "SOLUSDC",
  days: 90,
  initialDeposit: 10_000,     // $10K USD
  binStep: 100,               // 1% per bin (basis points)
  numBins: 64,                // 64 bins wide
  feeBps: 30,                 // 0.30% fee
  poolShare: 0.001,           // 0.1% of market volume
  sigma: 12,                  // gaussian distribution width (bins)
  shiftIntervalHours: 4,      // check shift every 4h
  shiftThresholdBins: 8,      // trigger shift if >8 bins off center
  rebalanceCostBps: 5,        // 5bps cost per rebalance
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Candle {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number; // quote volume (USDC)
}

interface Snapshot {
  hour: number;
  timestamp: number;
  price: number;
  holdValue: number;
  staticValue: number;
  shiftValue: number;
  feesStaticCum: number;
  feesShiftCum: number;
  staticInRange: boolean;
  shiftInRange: boolean;
}

interface StrategyState {
  centerBinId: number;       // center bin of the range
  lowerBinId: number;        // lowest bin in range
  upperBinId: number;        // highest bin in range
  totalValue: number;        // current portfolio value in USD
  cumulativeFees: number;    // total fees earned
  cumulativeIL: number;      // total impermanent loss (negative)
  hoursInRange: number;      // how many hours price was in range
  shiftCount: number;        // number of rebalances
  rebalanceCosts: number;    // total rebalance cost in USD
  // Track token composition per bin for IL calculation
  binWeights: number[];      // weight of liquidity in each bin (gaussian)
  // Track the "ideal" hold value at each step for IL
  initialPrice: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function gaussian(x: number, center: number, sigma: number): number {
  const d = x - center;
  return Math.exp(-(d * d) / (2 * sigma * sigma));
}

/** Convert a real price to a bin ID given the binStep */
function priceToBinId(price: number, binStep: number, referencePrice: number, referenceBinId: number): number {
  const ratio = price / referencePrice;
  const step = 1 + binStep / 10_000;
  const binsFromRef = Math.log(ratio) / Math.log(step);
  return Math.round(referenceBinId + binsFromRef);
}

/** Convert bin ID to price */
function binIdToPrice(binId: number, binStep: number, referencePrice: number, referenceBinId: number): number {
  const step = 1 + binStep / 10_000;
  return referencePrice * Math.pow(step, binId - referenceBinId);
}

/** Fetch a single page of Binance klines */
function fetchKlines(symbol: string, interval: string, startTime: number, limit: number): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&startTime=${startTime}&limit=${limit}`;
    https.get(url, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error(`Failed to parse Binance response: ${data.slice(0, 200)}`));
        }
      });
    }).on("error", reject);
  });
}

/** Fetch all candles for the configured period with pagination */
async function fetchAllCandles(): Promise<Candle[]> {
  const totalHours = CONFIG.days * 24;
  const endTime = Date.now();
  const startTime = endTime - totalHours * 60 * 60 * 1000;

  console.log(`Fetching ${totalHours} hourly candles from Binance...`);

  const candles: Candle[] = [];
  let cursor = startTime;
  const pageSize = 1000;

  while (candles.length < totalHours) {
    const raw = await fetchKlines(CONFIG.symbol, "1h", cursor, pageSize);
    if (raw.length === 0) break;

    for (const k of raw) {
      candles.push({
        openTime: k[0],
        open: parseFloat(k[1]),
        high: parseFloat(k[2]),
        low: parseFloat(k[3]),
        close: parseFloat(k[4]),
        volume: parseFloat(k[7]), // quote asset volume
      });
    }

    cursor = raw[raw.length - 1][0] + 1; // next ms after last candle
    if (raw.length < pageSize) break;

    // small delay to respect rate limits
    await new Promise((r) => setTimeout(r, 200));
  }

  console.log(`  Fetched ${candles.length} candles (${(candles.length / 24).toFixed(1)} days)\n`);
  return candles.slice(0, totalHours);
}

/** Create a gaussian weight distribution across bins */
function createBinWeights(numBins: number, sigma: number): number[] {
  const center = numBins / 2;
  const weights: number[] = [];
  let sum = 0;
  for (let i = 0; i < numBins; i++) {
    const w = gaussian(i, center, sigma);
    weights.push(w);
    sum += w;
  }
  // Normalize so weights sum to 1
  return weights.map((w) => w / sum);
}

/** Initialize a strategy state */
function initStrategy(centerBinId: number, initialPrice: number): StrategyState {
  const halfBins = CONFIG.numBins / 2;
  return {
    centerBinId,
    lowerBinId: centerBinId - halfBins,
    upperBinId: centerBinId + halfBins - 1,
    totalValue: CONFIG.initialDeposit,
    cumulativeFees: 0,
    cumulativeIL: 0,
    hoursInRange: 0,
    shiftCount: 0,
    rebalanceCosts: 0,
    binWeights: createBinWeights(CONFIG.numBins, CONFIG.sigma),
    initialPrice,
  };
}

/**
 * Compute impermanent loss for a constant-sum bin range.
 *
 * In a CLMM with constant-sum bins:
 * - Bins below active price are fully converted to Y (USDC)
 * - Bins above active price are fully converted to X (SOL)
 * - The active bin is partially converted
 *
 * IL = LP_value - HOLD_value for the same initial deposit
 */
function computeILFactor(
  currentPrice: number,
  initialPrice: number,
  state: StrategyState,
  binStep: number
): number {
  // For each bin, compute: what fraction is SOL vs USDC
  // Initial: 50/50 at center. Bins below center have more USDC, above have more SOL.
  // After price movement: bins that were crossed convert fully.

  const step = 1 + binStep / 10_000;
  const halfBins = CONFIG.numBins / 2;
  const lowerBinId = state.centerBinId - halfBins;

  // Hold value: if we held the initial 50/50 split
  const initialSolAmount = (CONFIG.initialDeposit * 0.5) / initialPrice;
  const initialUsdcAmount = CONFIG.initialDeposit * 0.5;
  const holdValue = initialSolAmount * currentPrice + initialUsdcAmount;

  // LP value: compute based on bin composition
  let lpValue = 0;
  for (let i = 0; i < CONFIG.numBins; i++) {
    const binId = lowerBinId + i;
    const binPrice = initialPrice * Math.pow(step, binId - state.centerBinId);
    const binDeposit = CONFIG.initialDeposit * state.binWeights[i];

    if (currentPrice >= binPrice * step) {
      // Price is above this bin — fully converted to USDC (Y)
      // This bin sold all its SOL at binPrice
      lpValue += binDeposit; // value stays as USDC equivalent
    } else if (currentPrice <= binPrice / step) {
      // Price is below this bin — fully in SOL (X)
      // Original USDC was used to buy SOL at binPrice
      const solInBin = binDeposit / binPrice;
      lpValue += solInBin * currentPrice;
    } else {
      // Active bin — partially converted
      // Proportional split based on price within bin
      const fraction = (currentPrice - binPrice / step) / (binPrice * step - binPrice / step);
      const usdcPart = binDeposit * fraction;
      const solPart = (binDeposit * (1 - fraction)) / binPrice;
      lpValue += usdcPart + solPart * currentPrice;
    }
  }

  // IL factor = (LP value / Hold value) - 1 (negative means IL)
  return (lpValue / holdValue) - 1;
}

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------

function runSimulation(candles: Candle[]): Snapshot[] {
  const startPrice = candles[0].close;
  const startBinId = 0; // reference bin

  // HOLD strategy
  const holdSolAmount = (CONFIG.initialDeposit * 0.5) / startPrice;
  const holdUsdcAmount = CONFIG.initialDeposit * 0.5;

  // STATIC strategy
  const staticState = initStrategy(startBinId, startPrice);

  // SHIFT strategy
  const shiftState = initStrategy(startBinId, startPrice);

  const snapshots: Snapshot[] = [];

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];
    const price = candle.close;

    // Current bin for this price
    const currentBin = priceToBinId(price, CONFIG.binStep, startPrice, startBinId);

    // --- HOLD ---
    const holdValue = holdSolAmount * price + holdUsdcAmount;

    // --- STATIC ---
    const staticInRange = currentBin >= staticState.lowerBinId && currentBin <= staticState.upperBinId;

    if (staticInRange) {
      staticState.hoursInRange++;
      // Earn fees
      const feeEarned = candle.volume * CONFIG.poolShare * CONFIG.feeBps / 10_000;
      staticState.cumulativeFees += feeEarned;
    }

    // Compute IL for static
    const staticILFactor = computeILFactor(price, startPrice, staticState, CONFIG.binStep);
    const staticHoldEquiv = holdSolAmount * price + holdUsdcAmount;
    const staticBaseValue = staticHoldEquiv * (1 + staticILFactor);
    staticState.totalValue = staticBaseValue + staticState.cumulativeFees;
    staticState.cumulativeIL = staticHoldEquiv * staticILFactor;

    // --- SHIFT ---
    const shiftInRange = currentBin >= shiftState.lowerBinId && currentBin <= shiftState.upperBinId;

    if (shiftInRange) {
      shiftState.hoursInRange++;
      const feeEarned = candle.volume * CONFIG.poolShare * CONFIG.feeBps / 10_000;
      shiftState.cumulativeFees += feeEarned;
    }

    // Check if shift needed (every shiftIntervalHours)
    if (i > 0 && i % CONFIG.shiftIntervalHours === 0) {
      const drift = Math.abs(currentBin - shiftState.centerBinId);
      if (drift > CONFIG.shiftThresholdBins) {
        // Re-center
        const prevCenter = shiftState.centerBinId;
        shiftState.centerBinId = currentBin;
        const halfBins = CONFIG.numBins / 2;
        shiftState.lowerBinId = currentBin - halfBins;
        shiftState.upperBinId = currentBin + halfBins - 1;

        // Pay rebalance cost
        const cost = shiftState.totalValue * CONFIG.rebalanceCostBps / 10_000;
        shiftState.rebalanceCosts += cost;
        shiftState.cumulativeFees -= cost; // deduct from net earnings
        shiftState.shiftCount++;

        // After shift, the "initial price" for IL calculation resets to current
        // because we re-deployed at the new center
        shiftState.initialPrice = price;
      }
    }

    // Compute IL for shift (relative to its last rebalance point)
    const shiftILFactor = computeILFactor(price, shiftState.initialPrice, shiftState, CONFIG.binStep);
    // Value since last shift: start from the value at last shift point
    const shiftHoldEquiv = holdSolAmount * price + holdUsdcAmount;
    // The shift strategy's base value accounts for IL since last rebalance
    // We need to track the value at each rebalance point
    const shiftBaseValue = shiftHoldEquiv * (1 + shiftILFactor);
    shiftState.totalValue = shiftBaseValue + shiftState.cumulativeFees;
    shiftState.cumulativeIL = shiftHoldEquiv * shiftILFactor;

    snapshots.push({
      hour: i,
      timestamp: candle.openTime,
      price,
      holdValue,
      staticValue: staticState.totalValue,
      shiftValue: shiftState.totalValue,
      feesStaticCum: staticState.cumulativeFees,
      feesShiftCum: shiftState.cumulativeFees,
      staticInRange,
      shiftInRange,
    });
  }

  return snapshots;
}

// ---------------------------------------------------------------------------
// Output: Summary Table
// ---------------------------------------------------------------------------

function printSummary(snapshots: Snapshot[], staticState: StrategyState, shiftState: StrategyState) {
  const first = snapshots[0];
  const last = snapshots[snapshots.length - 1];
  const totalHours = snapshots.length;

  const holdReturn = ((last.holdValue - CONFIG.initialDeposit) / CONFIG.initialDeposit) * 100;
  const staticReturn = ((last.staticValue - CONFIG.initialDeposit) / CONFIG.initialDeposit) * 100;
  const shiftReturn = ((last.shiftValue - CONFIG.initialDeposit) / CONFIG.initialDeposit) * 100;

  const mnmVsHold = shiftReturn - holdReturn;
  const mnmVsStatic = shiftReturn - staticReturn;

  const staticTimeInRange = (staticState.hoursInRange / totalHours) * 100;
  const shiftTimeInRange = (shiftState.hoursInRange / totalHours) * 100;

  const fmt = (n: number) => n >= 0 ? `$${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}` : `-$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  const fmtPct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
  const fmtMoney = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  console.log(`\n┌─────────────────────────────────────────────────────────┐`);
  console.log(`│  MnM Backtest: SOL/USDC — ${CONFIG.days} Days${" ".repeat(25 - CONFIG.days.toString().length)}│`);
  console.log(`│  Period: ${new Date(first.timestamp).toISOString().slice(0, 10)} to ${new Date(last.timestamp).toISOString().slice(0, 10)}       │`);
  console.log(`│  Price: $${first.price.toFixed(2)} → $${last.price.toFixed(2)}${" ".repeat(Math.max(1, 37 - first.price.toFixed(2).length - last.price.toFixed(2).length))}│`);
  console.log(`├─────────────┬──────────┬──────────┬──────────┬──────────┤`);
  console.log(`│ Strategy    │ End Value│ Return % │ Fees     │ IL       │`);
  console.log(`├─────────────┼──────────┼──────────┼──────────┼──────────┤`);
  console.log(`│ HOLD        │ ${fmt(last.holdValue).padStart(8)} │ ${fmtPct(holdReturn).padStart(8)} │ —        │ —        │`);
  console.log(`│ STATIC      │ ${fmt(last.staticValue).padStart(8)} │ ${fmtPct(staticReturn).padStart(8)} │ ${fmt(staticState.cumulativeFees).padStart(8)} │ ${fmt(staticState.cumulativeIL).padStart(8)} │`);
  console.log(`│ MnM SHIFT   │ ${fmt(last.shiftValue).padStart(8)} │ ${fmtPct(shiftReturn).padStart(8)} │ ${fmt(shiftState.cumulativeFees).padStart(8)} │ ${fmt(shiftState.cumulativeIL).padStart(8)} │`);
  console.log(`├─────────────┼──────────┼──────────┼──────────┼──────────┤`);
  console.log(`│ MnM vs HOLD │          │ ${fmtPct(mnmVsHold).padStart(8)} │          │          │`);
  console.log(`│ MnM vs STAT │          │ ${fmtPct(mnmVsStatic).padStart(8)} │          │          │`);
  console.log(`└─────────────┴──────────┴──────────┴──────────┴──────────┘`);
  console.log(`Shifts performed: ${shiftState.shiftCount} | Rebalance cost: ${fmtMoney(shiftState.rebalanceCosts)}`);
  console.log(`Time in range: STATIC ${staticTimeInRange.toFixed(1)}% | MnM SHIFT ${shiftTimeInRange.toFixed(1)}%`);
}

// ---------------------------------------------------------------------------
// Output: CSV
// ---------------------------------------------------------------------------

function writeCSV(snapshots: Snapshot[], outputDir: string) {
  const csvPath = path.join(outputDir, "backtest-results.csv");
  const header = "hour,timestamp,price,holdValue,staticValue,shiftValue,feesStaticCum,feesShiftCum,staticInRange,shiftInRange";
  const rows = snapshots.map((s) =>
    [
      s.hour,
      s.timestamp,
      s.price.toFixed(4),
      s.holdValue.toFixed(2),
      s.staticValue.toFixed(2),
      s.shiftValue.toFixed(2),
      s.feesStaticCum.toFixed(2),
      s.feesShiftCum.toFixed(2),
      s.staticInRange ? 1 : 0,
      s.shiftInRange ? 1 : 0,
    ].join(",")
  );
  fs.writeFileSync(csvPath, [header, ...rows].join("\n"));
  console.log(`\nCSV written to ${csvPath}`);
}

// ---------------------------------------------------------------------------
// Output: HTML Report
// ---------------------------------------------------------------------------

function writeHTML(snapshots: Snapshot[], staticState: StrategyState, shiftState: StrategyState, outputDir: string) {
  const htmlPath = path.join(outputDir, "backtest-report.html");
  const first = snapshots[0];
  const last = snapshots[snapshots.length - 1];
  const totalHours = snapshots.length;

  const holdReturn = ((last.holdValue - CONFIG.initialDeposit) / CONFIG.initialDeposit) * 100;
  const staticReturn = ((last.staticValue - CONFIG.initialDeposit) / CONFIG.initialDeposit) * 100;
  const shiftReturn = ((last.shiftValue - CONFIG.initialDeposit) / CONFIG.initialDeposit) * 100;
  const staticTimeInRange = (staticState.hoursInRange / totalHours) * 100;
  const shiftTimeInRange = (shiftState.hoursInRange / totalHours) * 100;

  // Sample data for charts (every 6h to keep HTML manageable)
  const sampled = snapshots.filter((_, i) => i % 6 === 0 || i === snapshots.length - 1);

  const labels = JSON.stringify(sampled.map((s) => new Date(s.timestamp).toISOString().slice(0, 10)));
  const prices = JSON.stringify(sampled.map((s) => +s.price.toFixed(2)));
  const holdValues = JSON.stringify(sampled.map((s) => +s.holdValue.toFixed(2)));
  const staticValues = JSON.stringify(sampled.map((s) => +s.staticValue.toFixed(2)));
  const shiftValues = JSON.stringify(sampled.map((s) => +s.shiftValue.toFixed(2)));
  const feesStatic = JSON.stringify(sampled.map((s) => +s.feesStaticCum.toFixed(2)));
  const feesShift = JSON.stringify(sampled.map((s) => +s.feesShiftCum.toFixed(2)));

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>MnM Backtest: SOL/USDC — ${CONFIG.days} Days</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js"></script>
<style>
  :root {
    --m-purple: #A866DD;
    --m-lime: #B6D162;
    --m-gray: #888;
    --m-bg: #0d0d14;
    --m-card: rgba(255,255,255,0.04);
    --m-border: rgba(255,255,255,0.06);
    --m-text: #e8e8f0;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: 'Inter', -apple-system, sans-serif;
    background: var(--m-bg);
    color: var(--m-text);
    padding: 2rem;
    line-height: 1.6;
  }
  h1 {
    font-size: 1.8rem;
    margin-bottom: 0.5rem;
    background: linear-gradient(135deg, var(--m-purple), var(--m-lime));
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .subtitle { color: var(--m-gray); margin-bottom: 2rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 2rem; }
  .stat-card {
    background: var(--m-card);
    border: 1px solid var(--m-border);
    border-radius: 12px;
    padding: 1.2rem;
  }
  .stat-card .label { font-size: 0.8rem; color: var(--m-gray); text-transform: uppercase; }
  .stat-card .value { font-size: 1.5rem; font-weight: 700; margin-top: 0.25rem; }
  .stat-card .value.purple { color: var(--m-purple); }
  .stat-card .value.lime { color: var(--m-lime); }
  .stat-card .value.gray { color: var(--m-gray); }
  .stat-card .value.green { color: #4ade80; }
  .stat-card .value.red { color: #f87171; }
  .chart-container {
    background: var(--m-card);
    border: 1px solid var(--m-border);
    border-radius: 12px;
    padding: 1.5rem;
    margin-bottom: 1.5rem;
  }
  .chart-container h2 { font-size: 1.1rem; margin-bottom: 1rem; color: var(--m-text); }
  canvas { width: 100% !important; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 2rem; }
  th, td { padding: 0.75rem 1rem; text-align: right; border-bottom: 1px solid var(--m-border); }
  th { color: var(--m-gray); font-size: 0.8rem; text-transform: uppercase; }
  td:first-child, th:first-child { text-align: left; }
  .footer { color: var(--m-gray); font-size: 0.8rem; margin-top: 2rem; text-align: center; }
  @media print {
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }
    body { background: var(--m-bg) !important; padding: 1.5rem; }
    h1 { -webkit-text-fill-color: var(--m-purple) !important; }
    .stat-card { background: rgba(255,255,255,0.06) !important; border: 1px solid rgba(255,255,255,0.1) !important; }
    .chart-container { background: rgba(255,255,255,0.06) !important; border: 1px solid rgba(255,255,255,0.1) !important; page-break-inside: avoid; }
    table { page-break-inside: avoid; }
  }
</style>
</head>
<body>

<h1>MnM Backtest Report</h1>
<p class="subtitle">SOL/USDC — ${CONFIG.days} Days (${new Date(first.timestamp).toISOString().slice(0, 10)} to ${new Date(last.timestamp).toISOString().slice(0, 10)})</p>

<div class="grid">
  <div class="stat-card">
    <div class="label">HOLD Return</div>
    <div class="value gray">${holdReturn >= 0 ? "+" : ""}${holdReturn.toFixed(1)}%</div>
  </div>
  <div class="stat-card">
    <div class="label">STATIC Return</div>
    <div class="value purple">${staticReturn >= 0 ? "+" : ""}${staticReturn.toFixed(1)}%</div>
  </div>
  <div class="stat-card">
    <div class="label">MnM SHIFT Return</div>
    <div class="value lime">${shiftReturn >= 0 ? "+" : ""}${shiftReturn.toFixed(1)}%</div>
  </div>
  <div class="stat-card">
    <div class="label">MnM vs HOLD</div>
    <div class="value ${shiftReturn - holdReturn >= 0 ? 'green' : 'red'}">${shiftReturn - holdReturn >= 0 ? "+" : ""}${(shiftReturn - holdReturn).toFixed(1)}%</div>
  </div>
  <div class="stat-card">
    <div class="label">MnM vs STATIC</div>
    <div class="value ${shiftReturn - staticReturn >= 0 ? 'green' : 'red'}">${shiftReturn - staticReturn >= 0 ? "+" : ""}${(shiftReturn - staticReturn).toFixed(1)}%</div>
  </div>
  <div class="stat-card">
    <div class="label">Shifts Performed</div>
    <div class="value lime">${shiftState.shiftCount}</div>
  </div>
  <div class="stat-card">
    <div class="label">Time in Range (Static)</div>
    <div class="value purple">${staticTimeInRange.toFixed(1)}%</div>
  </div>
  <div class="stat-card">
    <div class="label">Time in Range (MnM)</div>
    <div class="value lime">${shiftTimeInRange.toFixed(1)}%</div>
  </div>
</div>

<div class="chart-container">
  <h2>Portfolio Value Over Time</h2>
  <canvas id="valueChart" height="100"></canvas>
</div>

<div class="chart-container">
  <h2>Cumulative Fees Earned</h2>
  <canvas id="feesChart" height="80"></canvas>
</div>

<div class="chart-container">
  <h2>SOL/USDC Price</h2>
  <canvas id="priceChart" height="80"></canvas>
</div>

<table>
  <thead>
    <tr><th>Strategy</th><th>End Value</th><th>Return</th><th>Fees Earned</th><th>IL</th><th>Time in Range</th></tr>
  </thead>
  <tbody>
    <tr>
      <td>HOLD</td>
      <td>$${last.holdValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
      <td>${holdReturn >= 0 ? "+" : ""}${holdReturn.toFixed(1)}%</td>
      <td>—</td>
      <td>—</td>
      <td>—</td>
    </tr>
    <tr>
      <td style="color:var(--m-purple)">STATIC</td>
      <td>$${last.staticValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
      <td>${staticReturn >= 0 ? "+" : ""}${staticReturn.toFixed(1)}%</td>
      <td>$${staticState.cumulativeFees.toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
      <td>$${staticState.cumulativeIL.toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
      <td>${staticTimeInRange.toFixed(1)}%</td>
    </tr>
    <tr>
      <td style="color:var(--m-lime)">MnM SHIFT</td>
      <td>$${last.shiftValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
      <td>${shiftReturn >= 0 ? "+" : ""}${shiftReturn.toFixed(1)}%</td>
      <td>$${shiftState.cumulativeFees.toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
      <td>$${shiftState.cumulativeIL.toLocaleString("en-US", { maximumFractionDigits: 0 })}</td>
      <td>${shiftTimeInRange.toFixed(1)}%</td>
    </tr>
  </tbody>
</table>

<div class="footer">
  Generated by MnM AMM Backtest Engine — ${new Date().toISOString().slice(0, 10)} | <a href="https://mnm.ag" style="color:var(--m-purple)">mnm.ag</a>
</div>

<script>
const labels = ${labels};
const chartDefaults = {
  responsive: true,
  interaction: { mode: 'index', intersect: false },
  plugins: { legend: { labels: { color: '#e8e8f0' } } },
  scales: {
    x: { ticks: { color: '#888', maxTicksLimit: 12 }, grid: { color: 'rgba(255,255,255,0.04)' } },
    y: { ticks: { color: '#888' }, grid: { color: 'rgba(255,255,255,0.04)' } }
  }
};

// Portfolio Value Chart
new Chart(document.getElementById('valueChart'), {
  type: 'line',
  data: {
    labels,
    datasets: [
      { label: 'HOLD', data: ${holdValues}, borderColor: '#888', borderWidth: 1.5, pointRadius: 0, tension: 0.3 },
      { label: 'STATIC', data: ${staticValues}, borderColor: '#A866DD', borderWidth: 2, pointRadius: 0, tension: 0.3 },
      { label: 'MnM SHIFT', data: ${shiftValues}, borderColor: '#B6D162', borderWidth: 2, pointRadius: 0, tension: 0.3 },
    ]
  },
  options: { ...chartDefaults, scales: { ...chartDefaults.scales, y: { ...chartDefaults.scales.y, ticks: { ...chartDefaults.scales.y.ticks, callback: v => '$' + v.toLocaleString() } } } }
});

// Fees Chart
new Chart(document.getElementById('feesChart'), {
  type: 'line',
  data: {
    labels,
    datasets: [
      { label: 'STATIC Fees', data: ${feesStatic}, borderColor: '#A866DD', borderWidth: 2, pointRadius: 0, fill: true, backgroundColor: 'rgba(168,102,221,0.1)', tension: 0.3 },
      { label: 'MnM SHIFT Fees', data: ${feesShift}, borderColor: '#B6D162', borderWidth: 2, pointRadius: 0, fill: true, backgroundColor: 'rgba(182,209,98,0.1)', tension: 0.3 },
    ]
  },
  options: { ...chartDefaults, scales: { ...chartDefaults.scales, y: { ...chartDefaults.scales.y, ticks: { ...chartDefaults.scales.y.ticks, callback: v => '$' + v.toLocaleString() } } } }
});

// Price Chart
new Chart(document.getElementById('priceChart'), {
  type: 'line',
  data: {
    labels,
    datasets: [
      { label: 'SOL/USDC', data: ${prices}, borderColor: '#60a5fa', borderWidth: 1.5, pointRadius: 0, tension: 0.3 },
    ]
  },
  options: { ...chartDefaults, scales: { ...chartDefaults.scales, y: { ...chartDefaults.scales.y, ticks: { ...chartDefaults.scales.y.ticks, callback: v => '$' + v } } } }
});
</script>
</body>
</html>`;

  fs.writeFileSync(htmlPath, html);
  console.log(`HTML report written to ${htmlPath}`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log("═══════════════════════════════════════════════════════════");
  console.log("  MnM Backtest: Dynamic Bin Shifting vs Static CLMM");
  console.log("═══════════════════════════════════════════════════════════\n");

  console.log("Config:");
  console.log(`  Pair: ${CONFIG.symbol}`);
  console.log(`  Period: ${CONFIG.days} days`);
  console.log(`  Deposit: $${CONFIG.initialDeposit.toLocaleString()}`);
  console.log(`  Bins: ${CONFIG.numBins} × ${CONFIG.binStep}bps (${CONFIG.binStep / 100}% per bin)`);
  console.log(`  Fee: ${CONFIG.feeBps}bps | Pool share: ${(CONFIG.poolShare * 100).toFixed(2)}%`);
  console.log(`  Shift: every ${CONFIG.shiftIntervalHours}h, threshold ${CONFIG.shiftThresholdBins} bins, cost ${CONFIG.rebalanceCostBps}bps`);
  console.log();

  // Fetch price data
  const candles = await fetchAllCandles();
  if (candles.length < 24) {
    console.error("Not enough candle data. Exiting.");
    process.exit(1);
  }

  // Run simulation
  console.log("Running simulation...");
  const snapshots = runSimulation(candles);

  // Reconstruct final strategy states for the summary
  const startPrice = candles[0].close;
  const startBinId = 0;

  // Re-run to get final states (could optimize but keeps code simple)
  const staticState = initStrategy(startBinId, startPrice);
  const shiftState = initStrategy(startBinId, startPrice);

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];
    const price = candle.close;
    const currentBin = priceToBinId(price, CONFIG.binStep, startPrice, startBinId);

    // STATIC
    const staticInRange = currentBin >= staticState.lowerBinId && currentBin <= staticState.upperBinId;
    if (staticInRange) {
      staticState.hoursInRange++;
      staticState.cumulativeFees += candle.volume * CONFIG.poolShare * CONFIG.feeBps / 10_000;
    }
    const staticILFactor = computeILFactor(price, startPrice, staticState, CONFIG.binStep);
    const holdSolAmount = (CONFIG.initialDeposit * 0.5) / startPrice;
    const holdUsdcAmount = CONFIG.initialDeposit * 0.5;
    const staticHoldEquiv = holdSolAmount * price + holdUsdcAmount;
    staticState.totalValue = staticHoldEquiv * (1 + staticILFactor) + staticState.cumulativeFees;
    staticState.cumulativeIL = staticHoldEquiv * staticILFactor;

    // SHIFT
    const shiftInRange = currentBin >= shiftState.lowerBinId && currentBin <= shiftState.upperBinId;
    if (shiftInRange) {
      shiftState.hoursInRange++;
      shiftState.cumulativeFees += candle.volume * CONFIG.poolShare * CONFIG.feeBps / 10_000;
    }

    if (i > 0 && i % CONFIG.shiftIntervalHours === 0) {
      const drift = Math.abs(currentBin - shiftState.centerBinId);
      if (drift > CONFIG.shiftThresholdBins) {
        shiftState.centerBinId = currentBin;
        const halfBins = CONFIG.numBins / 2;
        shiftState.lowerBinId = currentBin - halfBins;
        shiftState.upperBinId = currentBin + halfBins - 1;
        const cost = shiftState.totalValue * CONFIG.rebalanceCostBps / 10_000;
        shiftState.rebalanceCosts += cost;
        shiftState.cumulativeFees -= cost;
        shiftState.shiftCount++;
        shiftState.initialPrice = price;
      }
    }

    const shiftILFactor = computeILFactor(price, shiftState.initialPrice, shiftState, CONFIG.binStep);
    const shiftHoldEquiv = holdSolAmount * price + holdUsdcAmount;
    shiftState.totalValue = shiftHoldEquiv * (1 + shiftILFactor) + shiftState.cumulativeFees;
    shiftState.cumulativeIL = shiftHoldEquiv * shiftILFactor;
  }

  // Output
  const outputDir = path.join(__dirname, "output");
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  printSummary(snapshots, staticState, shiftState);
  writeCSV(snapshots, outputDir);
  writeHTML(snapshots, staticState, shiftState, outputDir);

  console.log("\nDone!");
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
