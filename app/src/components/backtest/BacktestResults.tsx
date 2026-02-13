'use client';

import type { BacktestResults as Results } from '@/lib/backtest/types';
import { BacktestChart } from './BacktestChart';
import {
  advantageFanChart,
  returnFanChart,
  winRateChart,
  pnlChart,
  rolling3MReturnsChart,
  rolling3MSpreadChart,
  regimeReturnChart,
  regimeWinRateChart,
  sensitivity3MChart,
  sensitivity1YChart,
  sensitivityWinRateChart,
} from '@/lib/backtest/chart-configs';

const fmtPct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
const fmtUsd = (n: number) => {
  const sign = n >= 0 ? '+$' : '-$';
  return `${sign}${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
};

function Section({ children, delay = '0ms' }: { children: React.ReactNode; delay?: string }) {
  return (
    <div className="animate-slide-up" style={{ animationDelay: delay, animationFillMode: 'both' }}>
      {children}
    </div>
  );
}

export function BacktestResultsView({ data }: { data: Results }) {
  const { summaries, results, sensitivity, latestWindows, config } = data;
  const active = summaries.filter((s) => s.windowCount > 0);
  if (active.length === 0) return null;
  const longest = active[active.length - 1];
  const threeMonth = summaries.find((s) => s.label === '3 Months');
  const dep = config.initialDeposit;

  return (
    <div className="space-y-6">
      {/* Hero Stat Cards */}
      <Section delay="0ms">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="glass-card rounded-xl p-3 sm:p-4" style={{ background: 'linear-gradient(135deg, rgba(168,102,221,0.12), rgba(182,209,98,0.12))', borderColor: 'rgba(182,209,98,0.2)' }}>
            <div className="text-[10px] text-m-text-tertiary uppercase tracking-wider">MnM beats STATIC</div>
            <div className="text-xl sm:text-2xl font-bold text-[#4ade80] mt-1">{longest.shiftBeatsStaticPct.toFixed(0)}%</div>
            <div className="text-[10px] text-m-text-tertiary mt-0.5">of {longest.label} windows</div>
          </div>
          <div className="glass-card rounded-xl p-3 sm:p-4" style={{ background: 'linear-gradient(135deg, rgba(168,102,221,0.12), rgba(182,209,98,0.12))', borderColor: 'rgba(182,209,98,0.2)' }}>
            <div className="text-[10px] text-m-text-tertiary uppercase tracking-wider">{longest.label} MnM Med</div>
            <div className="text-xl sm:text-2xl font-bold text-m-accent-hot mt-1">{fmtPct(longest.shiftMedian)}</div>
            <div className="text-[10px] text-m-text-tertiary mt-0.5">P25 {fmtPct(longest.shiftP25)} / P75 {fmtPct(longest.shiftP75)}</div>
          </div>
          <div className="glass-card rounded-xl p-3 sm:p-4" style={{ background: 'linear-gradient(135deg, rgba(168,102,221,0.12), rgba(182,209,98,0.12))', borderColor: 'rgba(182,209,98,0.2)' }}>
            <div className="text-[10px] text-m-text-tertiary uppercase tracking-wider">{longest.label} STATIC Med</div>
            <div className="text-xl sm:text-2xl font-bold text-m-accent mt-1">{fmtPct(longest.staticMedian)}</div>
            <div className="text-[10px] text-m-text-tertiary mt-0.5">P25 {fmtPct(longest.staticP25)} / P75 {fmtPct(longest.staticP75)}</div>
          </div>
          <div className="glass-card rounded-xl p-3 sm:p-4">
            <div className="text-[10px] text-m-text-tertiary uppercase tracking-wider">Median Advantage</div>
            <div className="text-xl sm:text-2xl font-bold text-[#4ade80] mt-1">{fmtPct(longest.advantageMedian)}</div>
            <div className="text-[10px] text-m-text-tertiary mt-0.5">MnM − STATIC</div>
          </div>
          <div className="glass-card rounded-xl p-3 sm:p-4">
            <div className="text-[10px] text-m-text-tertiary uppercase tracking-wider">Time in Range</div>
            <div className="text-xl sm:text-2xl font-bold text-m-accent-hot mt-1">{longest.medianInRangeShift.toFixed(0)}%</div>
            <div className="text-[10px] text-m-text-tertiary mt-0.5">vs {longest.medianInRangeStatic.toFixed(0)}% STATIC</div>
          </div>
          <div className="glass-card rounded-xl p-3 sm:p-4">
            <div className="text-[10px] text-m-text-tertiary uppercase tracking-wider">Windows Analyzed</div>
            <div className="text-xl sm:text-2xl font-bold text-m-text-secondary mt-1">{active.reduce((s, x) => s + x.windowCount, 0).toLocaleString()}</div>
            <div className="text-[10px] text-m-text-tertiary mt-0.5">{active.length} horizons</div>
          </div>
        </div>
      </Section>

      {/* 1. Advantage Fan */}
      <Section delay="100ms">
        <BacktestChart
          config={advantageFanChart(summaries)}
          title="The Advantage Compounds With Time"
          subtitle="MnM return minus STATIC return (percentage points). Band = P10-P90 range; shaded core = P25-P75."
          height={300}
        />
      </Section>

      {/* 2. Return Fan */}
      <Section delay="150ms">
        <BacktestChart
          config={returnFanChart(summaries)}
          title="Return Distribution: MnM vs STATIC vs HOLD"
          subtitle="MnM shown as P10-P90 fan with median line. STATIC and HOLD shown as median lines."
          height={300}
        />
      </Section>

      {/* 3. Win Rate */}
      <Section delay="200ms">
        <BacktestChart
          config={winRateChart(summaries)}
          title="Win Rate by Horizon"
          subtitle="Percentage of windows where MnM outperforms each benchmark."
          height={250}
        />
      </Section>

      {/* Cross-Horizon Table */}
      <Section delay="250ms">
        <div className="glass-card rounded-xl p-5 overflow-x-auto">
          <h3 className="text-sm font-heading font-semibold text-m-text-primary mb-3">Cross-Horizon Comparison</h3>
          <table className="w-full text-xs min-w-[640px]">
            <thead>
              <tr className="border-b border-white/[0.06]">
                <th className="text-left py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Horizon</th>
                <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">N</th>
                <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">MnM P10</th>
                <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">P25</th>
                <th className="text-right py-2 px-2 text-m-accent-hot uppercase tracking-wider font-normal">MnM Med</th>
                <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">P75</th>
                <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">P90</th>
                <th className="text-right py-2 px-2 text-m-accent uppercase tracking-wider font-normal">STATIC</th>
                <th className="text-right py-2 px-2 text-[#fb923c] uppercase tracking-wider font-normal">DLMM+R</th>
                <th className="text-right py-2 px-2 text-[#22d3ee] uppercase tracking-wider font-normal">CLMM</th>
                <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">HOLD</th>
                <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Win S</th>
                <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Win H</th>
              </tr>
            </thead>
            <tbody>
              {active.map((s) => (
                <tr key={s.label} className={`border-b border-white/[0.04] ${s === longest ? 'bg-white/[0.02]' : ''}`}>
                  <td className="py-2 px-2 font-semibold text-m-text-primary">{s.label}</td>
                  <td className="py-2 px-2 text-right text-m-text-secondary">{s.windowCount}</td>
                  <td className="py-2 px-2 text-right text-m-text-tertiary">{fmtPct(s.shiftP10)}</td>
                  <td className="py-2 px-2 text-right text-m-text-secondary">{fmtPct(s.shiftP25)}</td>
                  <td className="py-2 px-2 text-right text-m-accent-hot font-semibold">{fmtPct(s.shiftMedian)}</td>
                  <td className="py-2 px-2 text-right text-m-text-secondary">{fmtPct(s.shiftP75)}</td>
                  <td className="py-2 px-2 text-right text-m-text-tertiary">{fmtPct(s.shiftP90)}</td>
                  <td className="py-2 px-2 text-right text-m-accent">{fmtPct(s.staticMedian)}</td>
                  <td className="py-2 px-2 text-right text-[#fb923c]">{fmtPct(s.dlmmRebalMedian)}</td>
                  <td className="py-2 px-2 text-right text-[#22d3ee]">{fmtPct(s.clmmMedian)}</td>
                  <td className="py-2 px-2 text-right text-m-text-tertiary">{fmtPct(s.holdMedian)}</td>
                  <td className={`py-2 px-2 text-right ${s.shiftBeatsStaticPct >= 50 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{s.shiftBeatsStaticPct.toFixed(0)}%</td>
                  <td className={`py-2 px-2 text-right ${s.shiftBeatsHoldPct >= 50 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{s.shiftBeatsHoldPct.toFixed(0)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {/* 4. PnL Chart + Table */}
      <Section delay="300ms">
        <BacktestChart
          config={pnlChart(latestWindows, dep)}
          title={`Profit & Loss by Horizon (Latest Window) — $${(dep / 1000).toFixed(0)}K`}
          subtitle="Dollar PnL on your deposit. Green = profit, red = loss."
          height={280}
        />
      </Section>

      <Section delay="320ms">
        <div className="glass-card rounded-xl p-5 overflow-x-auto">
          <h3 className="text-sm font-heading font-semibold text-m-text-primary mb-3">Latest Window PnL</h3>
          <table className="w-full text-xs min-w-[540px]">
            <thead>
              <tr className="border-b border-white/[0.06]">
                <th className="text-left py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Horizon</th>
                <th className="text-left py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Period</th>
                <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">HOLD</th>
                <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">STATIC</th>
                <th className="text-right py-2 px-2 text-[#fb923c] uppercase tracking-wider font-normal">DLMM+R</th>
                <th className="text-right py-2 px-2 text-[#22d3ee] uppercase tracking-wider font-normal">CLMM</th>
                <th className="text-right py-2 px-2 text-m-accent-hot uppercase tracking-wider font-normal">MnM</th>
                <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">MnM vs HOLD</th>
              </tr>
            </thead>
            <tbody>
              {latestWindows.map((w) => {
                const holdPnl = dep * w.holdReturn / 100;
                const staticPnl = dep * w.staticReturn / 100;
                const dlmmRebalPnl = dep * w.dlmmRebalReturn / 100;
                const clmmPnl = dep * w.clmmReturn / 100;
                const shiftPnl = dep * w.shiftReturn / 100;
                return (
                  <tr key={w.horizon} className="border-b border-white/[0.04]">
                    <td className="py-2 px-2 font-semibold text-m-text-primary">{w.horizon}</td>
                    <td className="py-2 px-2 text-m-text-secondary">{w.startDate} &rarr; {w.endDate}</td>
                    <td className={`py-2 px-2 text-right ${holdPnl >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtUsd(holdPnl)}</td>
                    <td className={`py-2 px-2 text-right ${staticPnl >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtUsd(staticPnl)}</td>
                    <td className={`py-2 px-2 text-right ${dlmmRebalPnl >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtUsd(dlmmRebalPnl)}</td>
                    <td className={`py-2 px-2 text-right ${clmmPnl >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtUsd(clmmPnl)}</td>
                    <td className={`py-2 px-2 text-right font-semibold ${shiftPnl >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtUsd(shiftPnl)}</td>
                    <td className={`py-2 px-2 text-right ${(shiftPnl - holdPnl) >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtUsd(shiftPnl - holdPnl)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      {/* 5 & 6. Rolling 3M */}
      <Section delay="350ms">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <BacktestChart
            config={rolling3MReturnsChart(results)}
            title="Rolling 3-Month Returns"
            subtitle="Each point = a 3-month window starting on that date."
            height={260}
          />
          <BacktestChart
            config={rolling3MSpreadChart(results)}
            title="MnM Advantage (Spread Over STATIC)"
            subtitle="Green fill = MnM outperformance; red = underperformance."
            height={260}
          />
        </div>
      </Section>

      {/* 7 & 8. Regime Analysis */}
      {threeMonth && threeMonth.regimeBreakdown.length > 0 && (
        <>
          <Section delay="400ms">
            <h2 className="text-lg font-heading font-semibold text-m-text-primary mb-1">Performance by Market Regime</h2>
            <p className="text-xs text-m-text-tertiary mb-4">
              3-month windows classified by dominant regime. Uptrend: &gt;15% rise | Downtrend: &gt;15% decline | Volatile: &gt;120% ann vol | Sideways: remainder.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <BacktestChart config={regimeReturnChart(summaries)} title="Median Return by Regime" height={240} />
              <BacktestChart config={regimeWinRateChart(summaries)} title="MnM Win Rate by Regime" height={240} />
            </div>
          </Section>

          <Section delay="420ms">
            <div className="glass-card rounded-xl p-5 overflow-x-auto">
              <table className="w-full text-xs min-w-[540px]">
                <thead>
                  <tr className="border-b border-white/[0.06]">
                    <th className="text-left py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Regime</th>
                    <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Windows</th>
                    <th className="text-right py-2 px-2 text-m-accent-hot uppercase tracking-wider font-normal">MnM Med</th>
                    <th className="text-right py-2 px-2 text-m-accent uppercase tracking-wider font-normal">STATIC Med</th>
                    <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Advantage</th>
                    <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Win Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {threeMonth.regimeBreakdown.map((r) => (
                    <tr key={r.regime} className="border-b border-white/[0.04]">
                      <td className="py-2 px-2 font-semibold text-m-text-primary capitalize">{r.regime}</td>
                      <td className="py-2 px-2 text-right text-m-text-secondary">{r.count}</td>
                      <td className="py-2 px-2 text-right text-m-accent-hot">{fmtPct(r.shiftMedianReturn)}</td>
                      <td className="py-2 px-2 text-right text-m-accent">{fmtPct(r.staticMedianReturn)}</td>
                      <td className="py-2 px-2 text-right text-[#4ade80]">{fmtPct(r.shiftMedianReturn - r.staticMedianReturn)}</td>
                      <td className={`py-2 px-2 text-right ${r.shiftWinRate >= 50 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{r.shiftWinRate.toFixed(0)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        </>
      )}

      {/* 9, 10, 11. Sensitivity */}
      {sensitivity.length > 0 && (
        <>
          <Section delay="450ms">
            <h2 className="text-lg font-heading font-semibold text-m-text-primary mb-1">Pool Share Sensitivity Analysis</h2>
            <p className="text-xs text-m-text-tertiary mb-4 max-w-3xl leading-relaxed">
              Pool share = fraction of DEX volume flowing through this pool. IL is independent of pool share, but fees scale linearly.
              At some threshold, fees outpace IL and LP becomes profitable vs HOLD.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <BacktestChart config={sensitivity3MChart(sensitivity)} title="3-Month Median Return by Pool Share" subtitle="Horizontal line = HOLD baseline." height={280} />
              <BacktestChart config={sensitivity1YChart(sensitivity)} title="1-Year Median Return by Pool Share" subtitle="Longer horizons amplify the fee advantage." height={280} />
            </div>
          </Section>

          <Section delay="480ms">
            <BacktestChart config={sensitivityWinRateChart(sensitivity)} title="MnM Win Rate vs STATIC by Pool Share" subtitle="Even at low pool shares, MnM's structural advantage holds." height={240} />
          </Section>

          <Section delay="500ms">
            <div className="glass-card rounded-xl p-5 overflow-x-auto">
              <h3 className="text-sm font-heading font-semibold text-m-text-primary mb-3">Sensitivity Cross-Reference</h3>
              <table className="w-full text-xs min-w-[540px]">
                <thead>
                  <tr className="border-b border-white/[0.06]">
                    <th className="text-left py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Share</th>
                    <th className="text-left py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Type</th>
                    <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">3M MnM</th>
                    <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">3M STATIC</th>
                    <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">3M Win%</th>
                    <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">1Y MnM</th>
                    <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">1Y STATIC</th>
                    <th className="text-right py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">1Y Win%</th>
                  </tr>
                </thead>
                <tbody>
                  {sensitivity.map((s) => {
                    const isBaseline = s.poolShare === config.poolShare;
                    return (
                      <tr key={s.poolShareLabel} className={`border-b border-white/[0.04] ${isBaseline ? 'bg-[rgba(182,209,98,0.06)]' : ''}`}>
                        <td className="py-2 px-2 font-semibold text-m-text-primary">{s.poolShareLabel}</td>
                        <td className="py-2 px-2 text-m-text-secondary">{s.desc}</td>
                        <td className={`py-2 px-2 text-right ${s.threeMonthShiftMedian >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtPct(s.threeMonthShiftMedian)}</td>
                        <td className={`py-2 px-2 text-right ${s.threeMonthStaticMedian >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtPct(s.threeMonthStaticMedian)}</td>
                        <td className="py-2 px-2 text-right text-m-text-secondary">{s.threeMonthWinRate.toFixed(0)}%</td>
                        <td className={`py-2 px-2 text-right ${s.oneYearShiftMedian >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtPct(s.oneYearShiftMedian)}</td>
                        <td className={`py-2 px-2 text-right ${s.oneYearStaticMedian >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtPct(s.oneYearStaticMedian)}</td>
                        <td className="py-2 px-2 text-right text-m-text-secondary">{s.oneYearWinRate.toFixed(0)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>
        </>
      )}

      {/* Parameters table */}
      <Section delay="550ms">
        <div className="glass-card rounded-xl p-5 overflow-x-auto">
          <h3 className="text-sm font-heading font-semibold text-m-text-primary mb-3">Simulation Parameters</h3>
          <table className="w-full text-xs min-w-[540px]">
            <thead>
              <tr className="border-b border-white/[0.06]">
                <th className="text-left py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal" style={{ width: '22%' }}>Parameter</th>
                <th className="text-left py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal" style={{ width: '18%' }}>Value</th>
                <th className="text-left py-2 px-2 text-m-text-tertiary uppercase tracking-wider font-normal">What it means</th>
              </tr>
            </thead>
            <tbody className="text-m-text-secondary">
              <tr className="border-b border-white/[0.04]">
                <td className="py-2 px-2 text-m-text-primary">Pair</td>
                <td className="py-2 px-2 font-mono">{config.symbol}</td>
                <td className="py-2 px-2 text-m-text-tertiary">The trading pair being simulated.</td>
              </tr>
              <tr className="border-b border-white/[0.04]">
                <td className="py-2 px-2 text-m-text-primary">Deposit</td>
                <td className="py-2 px-2 font-mono">${config.initialDeposit.toLocaleString()}</td>
                <td className="py-2 px-2 text-m-text-tertiary">Split 50/50 between the two tokens at the start of each window.</td>
              </tr>
              <tr className="border-b border-white/[0.04]">
                <td className="py-2 px-2 text-m-text-primary">Compounding</td>
                <td className="py-2 px-2 font-mono">{config.compound ? 'On' : 'Off'}</td>
                <td className="py-2 px-2 text-m-text-tertiary">
                  {config.compound
                    ? 'Earned fees are reinvested, growing the position and earning more over time.'
                    : 'Fees accumulate separately without being reinvested.'}
                </td>
              </tr>
              <tr className="border-b border-white/[0.04]">
                <td className="py-2 px-2 text-m-text-primary">Bins</td>
                <td className="py-2 px-2 font-mono">{config.numBins} &times; {config.binStep / 100}%</td>
                <td className="py-2 px-2 text-m-text-tertiary">Liquidity spread across {config.numBins} price bins, each covering a {config.binStep / 100}% increment.</td>
              </tr>
              <tr className="border-b border-white/[0.04]">
                <td className="py-2 px-2 text-m-text-primary">Gaussian Sigma</td>
                <td className="py-2 px-2 font-mono">{config.sigma} bins</td>
                <td className="py-2 px-2 text-m-text-tertiary">Bell curve width for liquidity concentration. Most money near center price.</td>
              </tr>
              <tr className="border-b border-white/[0.04]">
                <td className="py-2 px-2 text-m-text-primary">Sim Check Interval</td>
                <td className="py-2 px-2 font-mono">Every {config.shiftIntervalHours}h</td>
                <td className="py-2 px-2 text-m-text-tertiary">Simulation granularity — how often the backtest evaluates price drift. On-chain, MnM shifts bins automatically on every trade.</td>
              </tr>
              <tr className="border-b border-white/[0.04]">
                <td className="py-2 px-2 text-m-text-primary">Shift Threshold</td>
                <td className="py-2 px-2 font-mono">{config.shiftThresholdBins} bins</td>
                <td className="py-2 px-2 text-m-text-tertiary">How far price must drift before the simulation counts a rebalance cost. On-chain shifting is continuous and free.</td>
              </tr>
              <tr className="border-b border-white/[0.04]">
                <td className="py-2 px-2 text-m-text-primary">Rebalance Friction</td>
                <td className="py-2 px-2 font-mono">{config.rebalanceCostBps === 0 ? 'None' : `${config.rebalanceCostBps}bps`}</td>
                <td className="py-2 px-2 text-m-text-tertiary">
                  {config.rebalanceCostBps === 0
                    ? 'MnM shifts bins automatically on every trade at zero cost. No rebalancing friction.'
                    : `${(config.rebalanceCostBps / 100).toFixed(2)}% deducted per reposition — models manual CLMM withdraw/swap/re-deposit costs for comparison.`}
                </td>
              </tr>
              <tr className="border-b border-white/[0.04]">
                <td className="py-2 px-2 text-m-text-primary">Pool Share</td>
                <td className="py-2 px-2 font-mono">{(config.poolShare * 100).toFixed(2)}%</td>
                <td className="py-2 px-2 text-m-text-tertiary">Fraction of DEX volume flowing through this pool. See sensitivity analysis above.</td>
              </tr>
              <tr className="border-b border-white/[0.04]">
                <td className="py-2 px-2 text-m-text-primary">Volume Discount</td>
                <td className="py-2 px-2 font-mono">{config.dexVolumeDiscount}&times;</td>
                <td className="py-2 px-2 text-m-text-tertiary">Binance volume divided by {config.dexVolumeDiscount} to estimate on-chain DEX volume.</td>
              </tr>
              <tr>
                <td className="py-2 px-2 text-m-text-primary">Data</td>
                <td className="py-2 px-2 font-mono">~{config.fetchDays} days</td>
                <td className="py-2 px-2 text-m-text-tertiary">Hourly candles from Binance, covering multiple market cycles.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      {/* Footer */}
      <Section delay="600ms">
        <div className="text-center text-[11px] text-m-text-tertiary pt-4 border-t border-white/[0.06]">
          Generated by MnM AMM Backtest Engine — {new Date().toISOString().slice(0, 10)} |{' '}
          <a href="https://mnm.ag" className="text-m-accent hover:underline">mnm.ag</a>
        </div>
      </Section>
    </div>
  );
}
