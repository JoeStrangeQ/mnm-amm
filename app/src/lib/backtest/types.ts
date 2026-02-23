// ---------------------------------------------------------------------------
// Backtest Types — shared between UI and Web Worker
// ---------------------------------------------------------------------------

export interface Candle {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type MarketRegime = 'uptrend' | 'downtrend' | 'sideways' | 'volatile';

export interface WindowResult {
  horizon: string;
  startDate: string;
  endDate: string;
  startPrice: number;
  endPrice: number;
  priceChange: number;
  regime: MarketRegime;

  // The 3 strategies + hold baseline
  holdReturn: number;
  mnmReturn: number;
  mnmFees: number;
  mnmIL: number;
  mnmInRange: number;
  mnmShiftCount: number;

  dlmmReturn: number;
  dlmmFees: number;
  dlmmIL: number;
  dlmmInRange: number;
  dlmmRebalCount: number;
  dlmmRebalCost: number;

  clmmReturn: number;
  clmmFees: number;
  clmmIL: number;
  clmmInRange: number;
  clmmRebalCount: number;
  clmmRebalCost: number;

  // Win flags
  mnmBeatsDlmm: boolean;
  mnmBeatsClmm: boolean;
  mnmBeatsHold: boolean;
}

export interface HorizonSummary {
  label: string;
  windowCount: number;

  // MnM distribution
  mnmMedian: number;
  mnmP25: number;
  mnmP75: number;

  // Competitor medians
  dlmmMedian: number;
  clmmMedian: number;
  holdMedian: number;

  // Win rates
  mnmBeatsDlmmPct: number;
  mnmBeatsClmmPct: number;
  mnmBeatsHoldPct: number;

  // Regime breakdown
  regimeBreakdown: Array<{
    regime: MarketRegime;
    count: number;
    mnmMedian: number;
    dlmmMedian: number;
    clmmMedian: number;
    mnmWinRate: number;
  }>;
}

export interface BacktestConfig {
  symbol: string;
  quoteCurrency: string;
  fetchDays: number;
  initialDeposit: number;
  binStep: number;
  numBins: number;
  feeBps: number;
  poolShare: number;
  dexVolumeDiscount: number;
  sigma: number;
  shiftIntervalHours: number;
  shiftThresholdBins: number;
  rebalanceCostBps: number;
  compound: boolean;
}

export interface BacktestResults {
  config: BacktestConfig;
  summaries: HorizonSummary[];
  results: WindowResult[];
  candleCount: number;
}

// Worker message types
export type WorkerMessage =
  | { type: 'start'; config: BacktestConfig }
  | { type: 'cancel' };

export type WorkerProgress =
  | { type: 'progress'; stage: string; percent: number }
  | { type: 'complete'; results: BacktestResults }
  | { type: 'error'; message: string };
