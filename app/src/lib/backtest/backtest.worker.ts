// ---------------------------------------------------------------------------
// Web Worker — Backtest Pipeline
// Handles: fetch candles → simulate → sensitivity → post results
// ---------------------------------------------------------------------------

import { fetchAllCandles } from './candles';
import {
  createBinWeights,
  runRollingWindows,
  summarizeHorizon,
  runSensitivityAnalysis,
  getLatestWindows,
  HORIZONS,
} from './engine';
import type { BacktestConfig, WorkerMessage, WorkerProgress, BacktestResults } from './types';

function post(msg: WorkerProgress) {
  self.postMessage(msg);
}

let abortController: AbortController | null = null;

self.onmessage = async (e: MessageEvent<WorkerMessage>) => {
  if (e.data.type === 'cancel') {
    abortController?.abort();
    return;
  }

  if (e.data.type !== 'start') return;

  const config = e.data.config;
  abortController = new AbortController();

  try {
    // Stage 1: Fetch candles
    post({ type: 'progress', stage: 'Fetching price data from CoinGecko...', percent: 0 });

    const candles = await fetchAllCandles(
      config.symbol,
      config.fetchDays,
      (fetched, total) => {
        const pct = Math.min(30, Math.round((fetched / total) * 30));
        post({ type: 'progress', stage: `Fetching candles... ${fetched}/${total}`, percent: pct });
      },
      abortController.signal,
      config.quoteCurrency || 'usd',
    );

    if (candles.length < 7 * 24) {
      post({ type: 'error', message: `Not enough data: got ${candles.length} candles (need at least 168 for 1 week). Check that "${config.symbol}" is a valid CoinGecko coin ID.` });
      return;
    }

    // Stage 2: Run baseline simulation
    post({ type: 'progress', stage: 'Running rolling window simulations...', percent: 35 });
    const binWeights = createBinWeights(config);
    const results = runRollingWindows(candles, config, binWeights, undefined, (label, done, total) => {
      const horizonIdx = HORIZONS.findIndex((h) => h.label === label);
      const horizonPct = horizonIdx >= 0 ? horizonIdx / HORIZONS.length : 0;
      const pct = 35 + Math.round((horizonPct + (done / total) / HORIZONS.length) * 30);
      post({ type: 'progress', stage: `Simulating ${label}... (${done}/${total})`, percent: Math.min(65, pct) });
    });

    // Stage 3: Summarize
    post({ type: 'progress', stage: 'Computing summaries...', percent: 68 });
    const summaries = HORIZONS.map((h) => summarizeHorizon(results, h.label));

    // Stage 4: Sensitivity analysis
    post({ type: 'progress', stage: 'Running sensitivity analysis...', percent: 70 });
    const sensitivity = runSensitivityAnalysis(candles, config, binWeights, (scenario, idx, total) => {
      const pct = 70 + Math.round((idx / total) * 28);
      post({ type: 'progress', stage: `Sensitivity: ${scenario}...`, percent: Math.min(98, pct) });
    });

    // Stage 5: Collect latest windows
    const latestWindows = getLatestWindows(results);

    post({ type: 'progress', stage: 'Complete!', percent: 100 });

    const output: BacktestResults = {
      config,
      summaries,
      results,
      sensitivity,
      latestWindows,
      candleCount: candles.length,
    };

    post({ type: 'complete', results: output });
  } catch (err: any) {
    if (err?.message === 'Cancelled') return;
    post({ type: 'error', message: err?.message || 'Unknown error' });
  }
};
