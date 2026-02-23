'use client';

import type { BacktestResults as Results } from '@/lib/backtest/types';
import { BacktestChart } from './BacktestChart';
import {
  heroReturnsChart,
  winRateChart,
  rollingReturnsChart,
  regimeChart,
} from '@/lib/backtest/charts';

const fmtPct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;

function Section({ children, delay = '0ms' }: { children: React.ReactNode; delay?: string }) {
  return (
    <div className="animate-slide-up" style={{ animationDelay: delay, animationFillMode: 'both' }}>
      {children}
    </div>
  );
}

export function BacktestResultsView({ data }: { data: Results }) {
  const { summaries, results, config } = data;
  const active = summaries.filter((s) => s.windowCount > 0);
  if (active.length === 0) return null;

  const longest = active[active.length - 1];
  const oneYear = summaries.find((s) => s.label === '1 Year');
  const heroSummary = oneYear && oneYear.windowCount > 0 ? oneYear : longest;

  return (
    <div className="space-y-6">
      {/* Assumptions Box */}
      <Section delay="0ms">
        <div className="glass-card rounded-xl p-4 border-l-2 border-l-m-accent/40 text-xs text-m-text-secondary leading-relaxed">
          <span className="text-m-text-primary font-semibold">Assumptions: </span>
          <span className="text-[#B6D162] font-semibold">MnM Shift</span> — auto-repositions every trade, zero cost, always centered.{' '}
          <span className="text-[#fb923c] font-semibold">DLMM + Rebal</span> — same bins, manual check every ~8h, {config.rebalanceCostBps > 0 ? `${config.rebalanceCostBps * 2}bps` : '50bps'} friction per move.{' '}
          <span className="text-[#22d3ee] font-semibold">CLMM</span> — Orca/Uni v3, 2× tighter range, check every ~12h, {config.rebalanceCostBps > 0 ? `${Math.round(config.rebalanceCostBps * 3)}bps` : '75bps'} friction.{' '}
          <span className="text-m-text-tertiary font-semibold">HOLD</span> — 50/50 buy &amp; hold (baseline).
        </div>
      </Section>

      {/* Hero Stat Cards */}
      <Section delay="50ms">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="glass-card rounded-xl p-4" style={{ background: 'linear-gradient(135deg, rgba(168,102,221,0.12), rgba(182,209,98,0.12))', borderColor: 'rgba(182,209,98,0.2)' }}>
            <div className="text-[10px] text-m-text-tertiary uppercase tracking-wider">MnM Win Rate</div>
            <div className="text-2xl sm:text-3xl font-bold text-[#4ade80] mt-1 font-mono">{heroSummary.mnmBeatsDlmmPct.toFixed(0)}%</div>
            <div className="text-[10px] text-m-text-tertiary mt-0.5">vs DLMM · {heroSummary.label}</div>
          </div>
          <div className="glass-card rounded-xl p-4" style={{ background: 'linear-gradient(135deg, rgba(168,102,221,0.12), rgba(182,209,98,0.12))', borderColor: 'rgba(182,209,98,0.2)' }}>
            <div className="text-[10px] text-m-text-tertiary uppercase tracking-wider">{heroSummary.label} MnM Median</div>
            <div className="text-2xl sm:text-3xl font-bold text-[#B6D162] mt-1 font-mono">{fmtPct(heroSummary.mnmMedian)}</div>
            <div className="text-[10px] text-m-text-tertiary mt-0.5">P25 {fmtPct(heroSummary.mnmP25)} / P75 {fmtPct(heroSummary.mnmP75)}</div>
          </div>
          <div className="glass-card rounded-xl p-4">
            <div className="text-[10px] text-m-text-tertiary uppercase tracking-wider">{heroSummary.label} DLMM Median</div>
            <div className="text-2xl sm:text-3xl font-bold text-[#fb923c] mt-1 font-mono">{fmtPct(heroSummary.dlmmMedian)}</div>
            <div className="text-[10px] text-m-text-tertiary mt-0.5">MnM advantage: {fmtPct(heroSummary.mnmMedian - heroSummary.dlmmMedian)}</div>
          </div>
        </div>
      </Section>

      {/* Chart 1: Hero Returns */}
      <Section delay="100ms">
        <BacktestChart
          config={heroReturnsChart(summaries)}
          title="Cumulative Returns by Horizon"
          subtitle="MnM median with P25-P75 band. DLMM, CLMM, and HOLD shown as median lines."
          height={300}
        />
      </Section>

      {/* Chart 2: Win Rate */}
      <Section delay="150ms">
        <BacktestChart
          config={winRateChart(summaries)}
          title="MnM Win Rate by Horizon"
          subtitle="Percentage of rolling windows where MnM outperforms each competitor."
          height={250}
        />
      </Section>

      {/* Summary Table */}
      <Section delay="200ms">
        <div className="glass-card rounded-xl p-4 sm:p-5">
          <h3 className="text-sm font-heading font-semibold text-m-text-primary mb-3">Summary</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-white/[0.06]">
                <th className="text-left py-2 px-1 sm:px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Horizon</th>
                <th className="text-right py-2 px-1 sm:px-2 text-[#B6D162] uppercase tracking-wider font-normal">MnM</th>
                <th className="text-right py-2 px-1 sm:px-2 text-[#fb923c] uppercase tracking-wider font-normal">DLMM+R</th>
                <th className="text-right py-2 px-1 sm:px-2 text-[#22d3ee] uppercase tracking-wider font-normal">CLMM</th>
                <th className="text-right py-2 px-1 sm:px-2 text-m-text-tertiary uppercase tracking-wider font-normal">HOLD</th>
                <th className="text-right py-2 px-1 sm:px-2 text-m-text-tertiary uppercase tracking-wider font-normal">Win%</th>
              </tr>
            </thead>
            <tbody>
              {active.map((s) => (
                <tr key={s.label} className="border-b border-white/[0.04]">
                  <td className="py-2 px-1 sm:px-2 font-semibold text-m-text-primary">{s.label}</td>
                  <td className={`py-2 px-1 sm:px-2 text-right font-mono font-semibold ${s.mnmMedian >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtPct(s.mnmMedian)}</td>
                  <td className={`py-2 px-1 sm:px-2 text-right font-mono ${s.dlmmMedian >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtPct(s.dlmmMedian)}</td>
                  <td className={`py-2 px-1 sm:px-2 text-right font-mono ${s.clmmMedian >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtPct(s.clmmMedian)}</td>
                  <td className={`py-2 px-1 sm:px-2 text-right font-mono ${s.holdMedian >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{fmtPct(s.holdMedian)}</td>
                  <td className={`py-2 px-1 sm:px-2 text-right font-mono ${s.mnmBeatsDlmmPct >= 50 ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{s.mnmBeatsDlmmPct.toFixed(0)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {/* Charts 3 & 4: Rolling + Regime */}
      <Section delay="250ms">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <BacktestChart
            config={rollingReturnsChart(results)}
            title="Rolling 3-Month Returns"
            subtitle="Each point = a 3-month window starting on that date."
            height={260}
          />
          <BacktestChart
            config={regimeChart(summaries)}
            title="Performance by Market Regime"
            subtitle="3-month median returns grouped by market condition."
            height={260}
          />
        </div>
      </Section>

      {/* Footer */}
      <Section delay="300ms">
        <div className="text-center text-[11px] text-m-text-tertiary pt-4 border-t border-white/[0.06]">
          Generated by MnM · {new Date().toISOString().slice(0, 10)} |{' '}
          <a href="https://mnm.ag" className="text-m-accent hover:underline">mnm.ag</a>
        </div>
      </Section>
    </div>
  );
}
