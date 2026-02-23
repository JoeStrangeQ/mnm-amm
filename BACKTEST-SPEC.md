# Backtest Page — Redesign Spec

> Goal: Someone looks at this page and thinks "MnM clearly wins" in 5 seconds.

---

## Philosophy

**Cut ruthlessly.** The current page has 13 charts, 6 tables, sensitivity analysis by pool share AND deposit amount, a parameters table, regime tables, and too many model variants (5 strategies including "No Rebalance" and "Static + Rebalance" which confuse people). 

The new page has **3 strategies, 4 charts, 1 table, 1 assumptions box**. That's it.

---

## The 3 Strategies

| Strategy | What it models | Rebalance cost | Color |
|---|---|---|---|
| **MnM Shift** | Auto-repositions on every trade, zero cost | 0 bps | `#B6D162` (lime) |
| **DLMM + Manual Rebalance** | Same bin structure, user must withdraw/swap/re-deposit | 50 bps per reposition | `#fb923c` (orange) |
| **CLMM (Orca/Uni v3)** | Tighter range (2× concentrated), manual repositioning | 50 bps per reposition | `#22d3ee` (cyan) |

**HOLD** stays as a baseline reference line (gray dashed) but is NOT a "strategy" — it's just context.

**Killed:** "No Rebalance" (static, never move) and "Static + Rebalance" — nobody cares about deposit-and-forget, it's not a real strategy anyone uses. The interesting comparison is MnM vs the best you can do manually.

---

## File Plan

### Delete
- `app/src/lib/backtest/chart-configs.ts` — 13 chart factories, replace with 4
- Nothing else needs deleting — we simplify in-place

### Modify
- `app/src/lib/backtest/types.ts` — slim down types
- `app/src/lib/backtest/engine.ts` — remove static (no-rebalance), staticRebal, deposit sensitivity, pool share sensitivity
- `app/src/components/backtest/BacktestResults.tsx` — complete rewrite
- `app/src/components/backtest/BacktestConfig.tsx` — simplify
- `app/src/app/backtest/page.tsx` — minor cleanup

### Create
- `app/src/lib/backtest/charts.ts` — new slim chart config file (4 charts)

---

## New Types

```typescript
// types.ts — simplified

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
  mnmReturn: number;        // was shiftReturn
  mnmFees: number;
  mnmIL: number;
  mnmInRange: number;       // % time in range
  mnmShiftCount: number;
  
  dlmmReturn: number;       // was dlmmRebalReturn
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
  
  // Win rates (the money stats)
  mnmBeatsDlmmPct: number;
  mnmBeatsClmmPct: number;
  mnmBeatsHoldPct: number;
  
  // Regime breakdown (3-month only)
  regimeBreakdown: Array<{
    regime: MarketRegime;
    count: number;
    mnmMedian: number;
    dlmmMedian: number;
    clmmMedian: number;
    mnmWinRate: number;  // vs DLMM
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
  rebalanceCostBps: number;  // for DLMM/CLMM manual rebalance friction
  compound: boolean;
}

export interface BacktestResults {
  config: BacktestConfig;
  summaries: HorizonSummary[];
  results: WindowResult[];
  candleCount: number;
}
```

**What got cut:**
- `SensitivityResult` — pool share sensitivity (gone)
- `DepositSensitivityResult` — deposit sensitivity (gone, returns are %-based)
- `latestWindows` — redundant, derive from results
- All `static*` fields (no-rebalance model killed)
- `staticRebal*` fields (merged concept — DLMM+Rebal is the only DLMM comparison)
- Percentile fan data (P10/P90) — keep P25/P75 only for the hero chart
- `advantageMedian/P10/P25/P75/P90` — derived, don't store
- `shiftBest/shiftWorst` — nobody looks at these

---

## Simplified Engine

Keep `simulateWindow` but remove:
- All `static*` tracking (no-rebalance model)
- All `staticRebal*` tracking (merged into dlmm)
- `runSensitivityAnalysis()` — delete entirely
- `runDepositSensitivity()` — delete entirely
- `getLatestWindows()` — delete (derive in UI if needed)
- `POOL_SHARE_SCENARIOS` — delete
- `DEPOSIT_AMOUNTS` — delete

The simulation loop tracks exactly 3 strategies: MnM, DLMM+Rebal, CLMM. Same logic as today, just fewer variables.

### Horizons — reduce to 4

```typescript
export const HORIZONS = [
  { label: '1 Month',  hours: 30 * 24,   stepHours: 24 },
  { label: '3 Months', hours: 90 * 24,   stepHours: 72 },
  { label: '6 Months', hours: 180 * 24,  stepHours: 168 },
  { label: '1 Year',   hours: 365 * 24,  stepHours: 168 },
];
```

Kill "1 Week" (too noisy) and "2 Years" (not enough data for most pairs).

---

## Charts — 4 total

### Chart 1: Hero — Cumulative Return by Horizon (Line)
**Story:** "MnM wins at every time horizon, and the gap widens over time."

- X axis: horizons (1M, 3M, 6M, 1Y)
- Y axis: median return %
- Lines: MnM (lime, thick), DLMM+Rebal (orange, dashed), CLMM (cyan, dashed), HOLD (gray, dotted)
- MnM gets a P25-P75 shaded band to show consistency
- This is the `returnFanChart` simplified — kill the P10-P90 band, kill No Rebalance line

### Chart 2: Win Rate Bars
**Story:** "MnM beats manual strategies 80%+ of the time."

- X axis: horizons
- Y axis: win rate %
- 2 grouped bars per horizon: MnM > DLMM (orange), MnM > CLMM (cyan)
- Color: green if ≥70%, yellow-ish if ≥50%, red if <50%
- 50% reference line

### Chart 3: Rolling 3-Month Returns (Area)
**Story:** "This isn't cherry-picked — MnM wins consistently across market conditions."

- X axis: start date of each 3M window
- 3 overlapping lines: MnM (lime fill), DLMM (orange), CLMM (cyan)
- Shows the raw time series so people can see it's not one lucky period

### Chart 4: Regime Breakdown (Horizontal Bar)
**Story:** "MnM wins in every market condition — up, down, sideways, volatile."

- Y axis: regime labels (uptrend, downtrend, sideways, volatile)
- X axis: median return %
- 3 grouped horizontal bars per regime: MnM, DLMM, CLMM
- Shows MnM dominates regardless of market direction

---

## UI Layout (Wireframe)

```
┌─────────────────────────────────────────────────┐
│  Backtest                                        │
│  Compare MnM auto-shifting vs manual strategies │
│  using real market data.                         │
├─────────────────────────────────────────────────┤
│  CONFIG PANEL                                    │
│  [SOL/USD] [ETH/USD] [BTC/USD] [Custom]        │
│  Deposit: [$1K] [$10K] [$50K] [$100K] [$500K]  │
│  [⊡ Compound Fees]                               │
│  ▸ Advanced                                      │
│  [Run Backtest]                                  │
├─────────────────────────────────────────────────┤
│                                                  │
│  ┌─ ASSUMPTIONS BOX ─────────────────────────┐  │
│  │ MnM Shift: auto-repositions every trade,  │  │
│  │   zero cost.                               │  │
│  │ DLMM+Rebal: same bins, manual reposition  │  │
│  │   with 50bps friction per move.            │  │
│  │ CLMM: Orca/Uni v3, 2× tighter range,     │  │
│  │   50bps friction per reposition.           │  │
│  │ HOLD: 50/50 buy & hold (baseline).        │  │
│  └────────────────────────────────────────────┘  │
│                                                  │
│  ┌─ HERO STAT CARDS (3 across) ──────────────┐  │
│  │ ┌──────────┐ ┌──────────┐ ┌──────────┐   │  │
│  │ │ MnM wins │ │ 1Y MnM   │ │ 1Y DLMM  │   │  │
│  │ │  87%     │ │ +42.3%   │ │ +28.1%   │   │  │
│  │ │ vs DLMM  │ │ median   │ │ median   │   │  │
│  │ └──────────┘ └──────────┘ └──────────┘   │  │
│  └────────────────────────────────────────────┘  │
│                                                  │
│  ┌─ CHART 1: Cumulative Returns ──────────────┐ │
│  │  [hero line chart]                          │ │
│  │  MnM line above DLMM and CLMM at every    │ │
│  │  horizon, gap widening right               │ │
│  └─────────────────────────────────────────────┘ │
│                                                  │
│  ┌─ CHART 2: Win Rate ────────────────────────┐ │
│  │  [bar chart, green bars > 70%]              │ │
│  └─────────────────────────────────────────────┘ │
│                                                  │
│  ┌─ SUMMARY TABLE ────────────────────────────┐ │
│  │  Horizon │ MnM   │ DLMM  │ CLMM  │ HOLD  │ │
│  │  1 Month │+3.2%  │+1.8%  │+1.1%  │+2.0%  │ │
│  │  3 Month │+12.1% │+7.4%  │+5.2%  │+8.0%  │ │
│  │  6 Month │+25.3% │+15.2% │+11.8% │+18.0% │ │
│  │  1 Year  │+42.3% │+28.1% │+22.4% │+32.0% │ │
│  └─────────────────────────────────────────────┘ │
│                                                  │
│  ┌─ CHART 3: Rolling 3M ─┐ ┌─ CHART 4: Regime┐ │
│  │  [area lines]          │ │ [horiz bars]     │ │
│  └────────────────────────┘ └──────────────────┘ │
│                                                  │
│  ── Generated by MnM · mnm.ag ──                │
└─────────────────────────────────────────────────┘
```

### Mobile Layout
- Stat cards: stack to 1 column
- Charts: full width, stacked vertically
- Summary table: 5 columns is fine on mobile (Horizon + 4 values), use abbreviated headers (MnM/DLMM/CLMM/HOLD) — NO horizontal scroll needed
- Rolling + Regime charts: stack vertically instead of side-by-side

---

## Component Structure

```
app/backtest/page.tsx              — orchestrator (keep, minor cleanup)
components/backtest/
  BacktestConfig.tsx               — pair + deposit + compound + advanced (simplify)
  BacktestProgress.tsx             — keep as-is
  BacktestResults.tsx              — complete rewrite:
    ├── AssumptionsBox             — inline, ~10 lines
    ├── HeroStats                  — 3 stat cards
    ├── HeroChart                  — Chart 1
    ├── WinRateChart               — Chart 2
    ├── SummaryTable               — 1 table, 5 cols
    ├── RollingChart               — Chart 3
    └── RegimeChart                — Chart 4
  BacktestChart.tsx                — keep (generic Chart.js wrapper)
lib/backtest/
  types.ts                         — slimmed types (above)
  engine.ts                        — remove static/sensitivity/deposit
  charts.ts                        — NEW: 4 chart config factories
  pairs.ts                         — keep as-is
  backtest.worker.ts               — simplify (no sensitivity runs)
```

---

## Summary Table Spec

Single table, no horizontal scroll, mobile-friendly:

| Horizon | MnM | DLMM+R | CLMM | HOLD | MnM Win% |
|---|---|---|---|---|---|
| 1 Month | +3.2% | +1.8% | +1.1% | +2.0% | 78% |
| 3 Months | +12.1% | +7.4% | +5.2% | +8.0% | 85% |
| 6 Months | +25.3% | +15.2% | +11.8% | +18.0% | 89% |
| 1 Year | +42.3% | +28.1% | +22.4% | +32.0% | 92% |

- All values are medians
- "MnM Win%" = % of windows where MnM > DLMM+Rebal (the main competitor)
- MnM column gets green/bold treatment
- Cells colored: green if positive, red if negative
- On mobile: abbreviate "Horizon" column, use compact padding

---

## What We Killed (and Why)

| Cut | Reason |
|---|---|
| "No Rebalance" strategy | Nobody deploys and forgets. Not a real competitor. |
| "Static + Rebalance" strategy | Confusing overlap with DLMM+Rebal. |
| Advantage fan chart | Redundant — hero chart shows the same story better |
| Rolling 3M spread chart | Redundant with rolling 3M returns |
| PnL bars (latest window) | Latest window is one data point, misleading |
| PnL table | Same issue |
| Sensitivity by pool share | Interesting for us, not for users. Hide behind "Advanced" later if needed. |
| Deposit sensitivity | Returns are %-based. $10K → $100K is just 10×. No insight. |
| Sensitivity tables | See above |
| Parameters table | Move to a collapsible "Details" at the bottom if needed |
| Regime win rate polar chart | Cool looking, low information density. Horizontal bars are clearer. |
| P10/P90 bands | Too much visual noise. P25-P75 on hero chart is enough. |
| 1 Week horizon | Too noisy, gas costs dominate |
| 2 Year horizon | Insufficient data for most pairs |

**13 charts → 4 charts. 6+ tables → 1 table. 5 strategies → 3 strategies.**

---

## Config Simplification

Remove from default view:
- Pool share (default 0.1%, hide in Advanced)
- Sigma (default 12, hide in Advanced)
- Shift interval (default 4h, hide in Advanced)
- Shift threshold (default 8 bins, hide in Advanced)
- Rebalance friction (default 0 for MnM / derived for others, hide in Advanced)

Keep visible:
- Pair selector (pill buttons)
- Deposit amount (pill presets + custom input)
- Compound toggle
- Advanced ▸ (expandable)

---

## Implementation Priority

1. **Types + Engine** — slim down, rename fields
2. **Worker** — remove sensitivity/deposit runs (huge perf win — currently runs 6× pool share scenarios × 5 deposit amounts = 30 full rolling-window passes on top of the base run)
3. **Charts** — new `charts.ts` with 4 factories
4. **Results UI** — rewrite `BacktestResults.tsx`
5. **Config UI** — minor cleanup
