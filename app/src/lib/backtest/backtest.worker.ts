// ---------------------------------------------------------------------------
// Web Worker — Backtest Pipeline
// Fetch candles → simulate → summarize → done
// ---------------------------------------------------------------------------

import { fetchAllCandles } from './candles';
import {
  createBinWeights,
  runRollingWindows,
  summarizeHorizon,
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
        const pct = Math.min(40, Math.round((fetched / total) * 40));
        post({ type: 'progress', stage: `Fetching candles... ${fetched}/${total}`, percent: pct });
      },
      abortController.signal,
      config.quoteCurrency || 'usd',
    );

    if (candles.length < 30 * 24) {
      post({ type: 'error', message: `Not enough data: got ${candles.length} candles (need at least 720 for 1 month). Check that "${config.symbol}" is a valid CoinGecko coin ID.` });
      return;
    }

    // Stage 2: Run simulation
    post({ type: 'progress', stage: 'Running rolling window simulations...', percent: 45 });
    const binWeights = createBinWeights(config);
    const results = runRollingWindows(candles, config, binWeights, undefined, (label, done, total) => {
      const horizonIdx = HORIZONS.findIndex((h) => h.label === label);
      const horizonPct = horizonIdx >= 0 ? horizonIdx / HORIZONS.length : 0;
      const pct = 45 + Math.round((horizonPct + (done / total) / HORIZONS.length) * 45);
      post({ type: 'progress', stage: `Simulating ${label}... (${done}/${total})`, percent: Math.min(90, pct) });
    });

    // Stage 3: Summarize
    post({ type: 'progress', stage: 'Computing summaries...', percent: 92 });
    const summaries = HORIZONS.map((h) => summarizeHorizon(results, h.label));

    post({ type: 'progress', stage: 'Complete!', percent: 100 });

    const output: BacktestResults = {
      config,
      summaries,
      results,
      candleCount: candles.length,
    };

    post({ type: 'complete', results: output });
  } catch (err: any) {
    if (err?.message === 'Cancelled') return;
    post({ type: 'error', message: err?.message || 'Unknown error' });
  }
};
