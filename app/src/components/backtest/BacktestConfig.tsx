'use client';

import { useState } from 'react';
import { TRADING_PAIRS, DEFAULT_PAIR, type TradingPair } from '@/lib/backtest/pairs';
import type { BacktestConfig as Config } from '@/lib/backtest/types';

interface BacktestConfigProps {
  onRun: (config: Config) => void;
  onCancel: () => void;
  running: boolean;
}

export function BacktestConfigPanel({ onRun, onCancel, running }: BacktestConfigProps) {
  const [selectedPair, setSelectedPair] = useState<TradingPair>(DEFAULT_PAIR);
  const [customSymbol, setCustomSymbol] = useState('');
  const [useCustom, setUseCustom] = useState(false);
  const [deposit, setDeposit] = useState(100_000);
  const [compound, setCompound] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const DEPOSIT_PRESETS = [1_000, 10_000, 50_000, 100_000, 500_000];

  // Advanced params
  const [poolShare, setPoolShare] = useState(0.001);
  const [sigma, setSigma] = useState(12);
  const [shiftInterval, setShiftInterval] = useState(4);
  const [shiftThreshold, setShiftThreshold] = useState(8);
  const [rebalanceCost, setRebalanceCost] = useState(0);

  const handleRun = () => {
    const symbol = useCustom ? customSymbol.toLowerCase().trim() : selectedPair.symbol;
    const quoteCurrency = useCustom ? 'usd' : selectedPair.quoteCurrency;
    if (!symbol) return;

    onRun({
      symbol,
      quoteCurrency,
      fetchDays: 365,
      initialDeposit: deposit,
      binStep: 100,
      numBins: 64,
      feeBps: 30,
      poolShare,
      dexVolumeDiscount: 150,
      sigma,
      shiftIntervalHours: shiftInterval,
      shiftThresholdBins: shiftThreshold,
      rebalanceCostBps: rebalanceCost,
      compound,
    });
  };

  return (
    <div className="glass-card rounded-xl p-4 sm:p-6">
      {/* Pair selector */}
      <div className="mb-5">
        <label className="text-xs text-m-text-tertiary uppercase tracking-wider mb-2 block">
          Trading Pair
        </label>
        <div className="flex flex-wrap gap-2">
          {TRADING_PAIRS.map((pair) => (
            <button
              key={pair.symbol}
              onClick={() => { setSelectedPair(pair); setUseCustom(false); }}
              disabled={running}
              className={`px-4 py-1.5 text-sm rounded-full transition-all duration-200 ${
                !useCustom && selectedPair.symbol === pair.symbol
                  ? 'text-m-text-primary bg-white/[0.06] border border-white/[0.1]'
                  : 'text-m-text-secondary hover:text-m-text-primary hover:bg-white/[0.04] border border-transparent'
              } disabled:opacity-50`}
            >
              {pair.label}
            </button>
          ))}
          <button
            onClick={() => setUseCustom(true)}
            disabled={running}
            className={`px-4 py-1.5 text-sm rounded-full transition-all duration-200 ${
              useCustom
                ? 'text-m-text-primary bg-white/[0.06] border border-white/[0.1]'
                : 'text-m-text-secondary hover:text-m-text-primary hover:bg-white/[0.04] border border-transparent'
            } disabled:opacity-50`}
          >
            Custom
          </button>
        </div>

        {useCustom && (
          <div className="mt-3">
            <input
              type="text"
              value={customSymbol}
              onChange={(e) => setCustomSymbol(e.target.value)}
              placeholder="e.g. BNBUSDT"
              disabled={running}
              className="glass-input rounded-lg px-3 py-2 text-sm text-m-text-primary w-48 placeholder:text-m-text-tertiary outline-none disabled:opacity-50"
            />
            <p className="text-[11px] text-m-text-tertiary mt-1">
              Enter any CoinGecko coin ID (e.g. solana, bitcoin, jupiter-exchange-solana)
            </p>
          </div>
        )}
      </div>

      {/* Deposit */}
      <div className="mb-5">
        <label className="text-xs text-m-text-tertiary uppercase tracking-wider mb-2 block">
          Deposit Amount (USD)
        </label>
        <div className="flex flex-wrap gap-2 mb-2">
          {DEPOSIT_PRESETS.map((amt) => (
            <button
              key={amt}
              onClick={() => setDeposit(amt)}
              disabled={running}
              className={`px-3 py-1.5 text-sm rounded-full transition-all duration-200 font-mono ${
                deposit === amt
                  ? 'text-m-text-primary bg-white/[0.06] border border-white/[0.1]'
                  : 'text-m-text-secondary hover:text-m-text-primary hover:bg-white/[0.04] border border-transparent'
              } disabled:opacity-50`}
            >
              ${amt >= 1000 ? `${amt / 1000}K` : amt}
            </button>
          ))}
        </div>
        <input
          type="number"
          value={deposit}
          onChange={(e) => setDeposit(Number(e.target.value))}
          disabled={running}
          className="glass-input rounded-lg px-3 py-2 text-sm text-m-text-primary w-40 font-mono outline-none disabled:opacity-50"
        />
      </div>

      {/* Compounding toggle */}
      <div className="mb-5 flex items-center gap-3">
        <button
          onClick={() => setCompound(!compound)}
          disabled={running}
          className="relative w-10 h-5 rounded-full transition-colors duration-200 disabled:opacity-50"
          style={{ backgroundColor: compound ? 'rgba(182, 209, 98, 0.4)' : 'rgba(255, 255, 255, 0.08)' }}
        >
          <span
            className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-200"
            style={{ transform: compound ? 'translateX(20px)' : 'translateX(0)' }}
          />
        </button>
        <div>
          <span className="text-sm text-m-text-primary">Compound Fees</span>
          <p className="text-[11px] text-m-text-tertiary">
            {compound
              ? 'Fees are reinvested — earned fees grow your position and earn more over time.'
              : 'Fees accumulate separately without being reinvested into the pool.'}
          </p>
        </div>
      </div>

      {/* Advanced toggle */}
      <button
        onClick={() => setShowAdvanced(!showAdvanced)}
        className="text-xs text-m-text-secondary hover:text-m-text-primary transition-colors mb-4 flex items-center gap-1"
      >
        <span className={`inline-block transition-transform ${showAdvanced ? 'rotate-90' : ''}`}>&#9654;</span>
        Advanced Settings
      </button>

      {showAdvanced && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 mb-5 p-4 rounded-lg bg-white/[0.02] border border-white/[0.04]">
          <div>
            <label className="text-[11px] text-m-text-tertiary block mb-1">Pool Share</label>
            <input type="number" step="0.0001" value={poolShare} onChange={(e) => setPoolShare(Number(e.target.value))}
              disabled={running} className="glass-input rounded px-2 py-1 text-xs font-mono w-full outline-none disabled:opacity-50 text-m-text-primary" />
            <span className="text-[10px] text-m-text-tertiary">{(poolShare * 100).toFixed(2)}% of DEX volume</span>
          </div>
          <div>
            <label className="text-[11px] text-m-text-tertiary block mb-1">Sigma (bins)</label>
            <input type="number" value={sigma} onChange={(e) => setSigma(Number(e.target.value))}
              disabled={running} className="glass-input rounded px-2 py-1 text-xs font-mono w-full outline-none disabled:opacity-50 text-m-text-primary" />
            <span className="text-[10px] text-m-text-tertiary">Gaussian spread width</span>
          </div>
          <div>
            <label className="text-[11px] text-m-text-tertiary block mb-1">Sim Check Interval (hrs)</label>
            <input type="number" value={shiftInterval} onChange={(e) => setShiftInterval(Number(e.target.value))}
              disabled={running} className="glass-input rounded px-2 py-1 text-xs font-mono w-full outline-none disabled:opacity-50 text-m-text-primary" />
            <span className="text-[10px] text-m-text-tertiary">Candle resolution for shift eval</span>
          </div>
          <div>
            <label className="text-[11px] text-m-text-tertiary block mb-1">Shift Threshold (bins)</label>
            <input type="number" value={shiftThreshold} onChange={(e) => setShiftThreshold(Number(e.target.value))}
              disabled={running} className="glass-input rounded px-2 py-1 text-xs font-mono w-full outline-none disabled:opacity-50 text-m-text-primary" />
            <span className="text-[10px] text-m-text-tertiary">Bins drifted before rebalance cost applies</span>
          </div>
          <div>
            <label className="text-[11px] text-m-text-tertiary block mb-1">Rebalance Friction (bps)</label>
            <input type="number" value={rebalanceCost} onChange={(e) => setRebalanceCost(Number(e.target.value))}
              disabled={running} className="glass-input rounded px-2 py-1 text-xs font-mono w-full outline-none disabled:opacity-50 text-m-text-primary" />
            <span className="text-[10px] text-m-text-tertiary">{rebalanceCost === 0 ? 'MnM shifts for free — set >0 to model manual CLMM costs' : `${(rebalanceCost / 100).toFixed(2)}% per reposition (manual CLMM comparison)`}</span>
          </div>
        </div>
      )}

      {/* Run / Cancel */}
      <div className="flex gap-3">
        {running ? (
          <button
            onClick={onCancel}
            className="px-6 py-2 text-sm font-semibold rounded-lg bg-m-accent-danger/20 border border-m-accent-danger/40 text-m-accent-danger hover:bg-m-accent-danger/30 transition-all"
          >
            Cancel
          </button>
        ) : (
          <button
            onClick={handleRun}
            className="btn-cta px-6 py-2 text-sm rounded-lg transition-all"
          >
            Run Backtest
          </button>
        )}
      </div>
    </div>
  );
}
