'use client';

import { useState, useRef, useCallback } from 'react';
import type { BacktestConfig, BacktestResults, WorkerProgress } from '@/lib/backtest/types';
import { BacktestConfigPanel } from '@/components/backtest/BacktestConfig';
import { BacktestProgress } from '@/components/backtest/BacktestProgress';
import { BacktestResultsView } from '@/components/backtest/BacktestResults';

type State = 'idle' | 'running' | 'complete' | 'error';

export default function BacktestPage() {
  const [state, setState] = useState<State>('idle');
  const [stage, setStage] = useState('');
  const [percent, setPercent] = useState(0);
  const [results, setResults] = useState<BacktestResults | null>(null);
  const [error, setError] = useState('');
  const workerRef = useRef<Worker | null>(null);

  const handleRun = useCallback((config: BacktestConfig) => {
    // Terminate existing worker if any
    workerRef.current?.terminate();

    setState('running');
    setStage('Initializing...');
    setPercent(0);
    setResults(null);
    setError('');

    const worker = new Worker(
      new URL('../../lib/backtest/backtest.worker.ts', import.meta.url)
    );
    workerRef.current = worker;

    worker.onmessage = (e: MessageEvent<WorkerProgress>) => {
      const msg = e.data;
      if (msg.type === 'progress') {
        setStage(msg.stage);
        setPercent(msg.percent);
      } else if (msg.type === 'complete') {
        setResults(msg.results);
        setState('complete');
        worker.terminate();
        workerRef.current = null;
      } else if (msg.type === 'error') {
        setError(msg.message);
        setState('error');
        worker.terminate();
        workerRef.current = null;
      }
    };

    worker.onerror = (e) => {
      setError(e.message || 'Worker error');
      setState('error');
      worker.terminate();
      workerRef.current = null;
    };

    worker.postMessage({ type: 'start', config });
  }, []);

  const handleCancel = useCallback(() => {
    workerRef.current?.postMessage({ type: 'cancel' });
    workerRef.current?.terminate();
    workerRef.current = null;
    setState('idle');
  }, []);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6">
      {/* Header */}
      <div
        className="mb-6 sm:mb-8 animate-slide-up"
        style={{ animationDelay: '0ms', animationFillMode: 'both' }}
      >
        <h1 className="text-2xl sm:text-3xl font-heading font-bold text-m-text-primary mb-2">
          Backtest
        </h1>
        <p className="text-sm sm:text-base text-m-text-secondary max-w-2xl">
          Compare MnM Dynamic Shifting vs Static CLMM across thousands of rolling windows.
          Real Binance data, statistical distributions — not cherry-picked periods.
        </p>
      </div>

      {/* Config Panel */}
      <div
        className="mb-6 animate-slide-up"
        style={{ animationDelay: '100ms', animationFillMode: 'both' }}
      >
        <BacktestConfigPanel
          onRun={handleRun}
          onCancel={handleCancel}
          running={state === 'running'}
        />
      </div>

      {/* Progress */}
      {state === 'running' && (
        <div className="mb-6">
          <BacktestProgress stage={stage} percent={percent} />
        </div>
      )}

      {/* Error */}
      {state === 'error' && (
        <div
          className="glass-card rounded-xl p-5 mb-6 border-m-accent-danger/30 animate-slide-up"
          style={{ animationFillMode: 'both' }}
        >
          <div className="text-sm text-m-accent-danger font-mono">{error}</div>
        </div>
      )}

      {/* Results */}
      {state === 'complete' && results && (
        <BacktestResultsView data={results} />
      )}
    </div>
  );
}
