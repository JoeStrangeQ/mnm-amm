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
  holdReturn: number;
  staticReturn: number;
  shiftReturn: number;
  staticFees: number;
  shiftFees: number;
  staticIL: number;
  shiftIL: number;
  staticInRange: number;
  shiftInRange: number;
  shiftCount: number;
  rebalanceCost: number;
  shiftBeatsStatic: boolean;
  shiftBeatsHold: boolean;
  // Comparison models
  dlmmRebalReturn: number;  // DLMM with manual rebalancing (same bins, but withdraw/swap/re-deposit friction)
  dlmmRebalFees: number;
  dlmmRebalIL: number;
  dlmmRebalCost: number;    // Total rebalancing friction paid
  dlmmRebalCount: number;   // Number of manual rebalances
  dlmmRebalInRange: number;
  staticRebalReturn: number;  // Static DLMM with manual rebalancing
  staticRebalFees: number;
  staticRebalIL: number;
  staticRebalCost: number;
  staticRebalCount: number;
  staticRebalInRange: number;
  clmmReturn: number;       // Concentrated liquidity (Uniswap v3 / Orca style) return
  clmmFees: number;
  clmmIL: number;
  clmmInRange: number;
  clmmRebalCost: number;    // Total CLMM rebalancing friction
  clmmRebalCount: number;   // Number of CLMM rebalances
  shiftBeatsDlmmRebal: boolean;
  shiftBeatsClmm: boolean;
  shiftBeatsStaticRebal: boolean;
}

export interface HorizonSummary {
  label: string;
  windowCount: number;
  shiftMedian: number;
  shiftP10: number;
  shiftP25: number;
  shiftP75: number;
  shiftP90: number;
  shiftBest: number;
  shiftWorst: number;
  staticMedian: number;
  staticP10: number;
  staticP25: number;
  staticP75: number;
  staticP90: number;
  holdMedian: number;
  advantageMedian: number;
  advantageP10: number;
  advantageP25: number;
  advantageP75: number;
  advantageP90: number;
  shiftBeatsStaticPct: number;
  shiftBeatsHoldPct: number;
  medianInRangeStatic: number;
  medianInRangeShift: number;
  medianShiftCount: number;
  medianFeesDelta: number;
  // Comparison models
  staticRebalMedian: number;
  dlmmRebalMedian: number;
  clmmMedian: number;
  shiftBeatsStaticRebalPct: number;
  shiftBeatsDlmmRebalPct: number;
  shiftBeatsClmmPct: number;
  regimeBreakdown: Array<{
    regime: MarketRegime;
    count: number;
    shiftWinRate: number;
    shiftMedianReturn: number;
    staticMedianReturn: number;
  }>;
}

export interface SensitivityResult {
  poolShareLabel: string;
  poolShare: number;
  desc: string;
  horizonSummaries: HorizonSummary[];
  threeMonthShiftMedian: number;
  threeMonthStaticMedian: number;
  threeMonthHoldMedian: number;
  threeMonthWinRate: number;
  oneYearShiftMedian: number;
  oneYearStaticMedian: number;
  oneYearHoldMedian: number;
  oneYearWinRate: number;
  threeMonthBeatsHold: boolean;
  oneYearBeatsHold: boolean;
}

export interface BacktestConfig {
  symbol: string;         // CoinGecko coin ID (e.g. 'solana')
  quoteCurrency: string;  // CoinGecko vs_currency (e.g. 'usd')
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
  sensitivity: SensitivityResult[];
  latestWindows: WindowResult[];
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
