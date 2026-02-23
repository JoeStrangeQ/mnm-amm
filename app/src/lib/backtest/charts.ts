// ---------------------------------------------------------------------------
// Chart.js Configuration Factories — 4 charts for the backtest results
// ---------------------------------------------------------------------------

import type { HorizonSummary, WindowResult } from './types';

const C = {
  lime: '#B6D162',
  orange: '#fb923c',
  cyan: '#22d3ee',
  gray: '#666',
  green: '#4ade80',
  text: '#e8e8f0',
  limeFill: 'rgba(182,209,98,0.15)',
  limeFillDark: 'rgba(182,209,98,0.30)',
};

const baseScales = {
  x: { ticks: { color: '#888', maxTicksLimit: 10 }, grid: { color: 'rgba(255,255,255,0.04)' } },
  y: { ticks: { color: '#888' }, grid: { color: 'rgba(255,255,255,0.06)' } },
};

const baseLegend = {
  labels: { color: C.text, usePointStyle: true, pointStyle: 'rectRounded' as const, padding: 16 },
};

// ---------------------------------------------------------------------------
// 1. Hero Returns — line chart with MnM P25-P75 band
// ---------------------------------------------------------------------------
export function heroReturnsChart(summaries: HorizonSummary[]) {
  const active = summaries.filter((s) => s.windowCount > 0);
  const labels = active.map((s) => s.label);

  return {
    type: 'line' as const,
    data: {
      labels,
      datasets: [
        // MnM P25-P75 band
        { label: 'MnM P25-P75', data: active.map((s) => +s.mnmP75.toFixed(1)), fill: '+1',
          backgroundColor: C.limeFillDark, borderColor: 'transparent', pointRadius: 0, tension: 0.4, order: 4 },
        { label: '_p25', data: active.map((s) => +s.mnmP25.toFixed(1)),
          backgroundColor: C.limeFillDark, borderColor: 'transparent', pointRadius: 0, tension: 0.4, fill: false, order: 4 },
        // MnM median line
        { label: 'MnM Shift (median)', data: active.map((s) => +s.mnmMedian.toFixed(1)),
          borderColor: C.lime, borderWidth: 3, pointRadius: 6, pointBackgroundColor: C.lime,
          pointBorderColor: '#0d0d14', pointBorderWidth: 2, tension: 0.4, fill: false, order: 1 },
        // DLMM
        { label: 'DLMM + Rebal', data: active.map((s) => +s.dlmmMedian.toFixed(1)),
          borderColor: C.orange, borderWidth: 2, pointRadius: 4, pointBackgroundColor: C.orange,
          pointBorderColor: '#0d0d14', pointBorderWidth: 2, borderDash: [6, 3], tension: 0.4, fill: false, order: 2 },
        // CLMM
        { label: 'CLMM (Orca/Uni v3)', data: active.map((s) => +s.clmmMedian.toFixed(1)),
          borderColor: C.cyan, borderWidth: 2, pointRadius: 4, pointBackgroundColor: C.cyan,
          pointBorderColor: '#0d0d14', pointBorderWidth: 2, borderDash: [3, 3], tension: 0.4, fill: false, order: 2.5 },
        // HOLD
        { label: 'HOLD', data: active.map((s) => +s.holdMedian.toFixed(1)),
          borderColor: C.gray, borderWidth: 1.5, pointRadius: 3, pointBackgroundColor: C.gray,
          borderDash: [4, 4], tension: 0.4, fill: false, order: 3 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: {
        legend: { ...baseLegend, labels: { ...baseLegend.labels, filter: (item: any) => !item.text.startsWith('_') } },
      },
      scales: {
        ...baseScales,
        y: { ...baseScales.y, title: { display: true, text: 'Median Return (%)', color: '#888' },
             ticks: { ...baseScales.y.ticks, callback: (v: any) => v + '%' } },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Win Rate — bar chart
// ---------------------------------------------------------------------------
export function winRateChart(summaries: HorizonSummary[]) {
  const active = summaries.filter((s) => s.windowCount > 0);
  const labels = active.map((s) => s.label);
  const vsDlmm = active.map((s) => +s.mnmBeatsDlmmPct.toFixed(0));
  const vsClmm = active.map((s) => +s.mnmBeatsClmmPct.toFixed(0));

  const barColor = (v: number, base: string) =>
    v >= 70 ? C.green + 'cc' : v >= 50 ? base + '99' : '#f87171' + '99';

  return {
    type: 'bar' as const,
    data: {
      labels,
      datasets: [
        { label: 'MnM > DLMM+Rebal', data: vsDlmm,
          backgroundColor: vsDlmm.map((v) => barColor(v, C.orange)),
          borderColor: C.orange, borderWidth: 1, borderRadius: 6, barPercentage: 0.35, categoryPercentage: 0.85 },
        { label: 'MnM > CLMM', data: vsClmm,
          backgroundColor: vsClmm.map((v) => barColor(v, C.cyan)),
          borderColor: C.cyan, borderWidth: 1, borderRadius: 6, barPercentage: 0.35, categoryPercentage: 0.85 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: baseLegend,
        annotation: {
          annotations: {
            line50: { type: 'line', yMin: 50, yMax: 50, borderColor: C.gray, borderWidth: 1, borderDash: [4, 4] },
          },
        },
      },
      scales: {
        ...baseScales,
        y: { ...baseScales.y, min: 0, max: 100,
             ticks: { ...baseScales.y.ticks, stepSize: 25, callback: (v: any) => v + '%' } },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Rolling 3-Month Returns — area lines
// ---------------------------------------------------------------------------
export function rollingReturnsChart(results: WindowResult[]) {
  const threeMonth = results.filter((r) => r.horizon === '3 Months');
  const labels = threeMonth.map((r) => r.startDate);

  return {
    type: 'line' as const,
    data: {
      labels,
      datasets: [
        { label: 'MnM Shift', data: threeMonth.map((r) => +r.mnmReturn.toFixed(1)),
          borderColor: C.lime, borderWidth: 2, pointRadius: 0, tension: 0.3,
          fill: true, backgroundColor: C.limeFill },
        { label: 'DLMM + Rebal', data: threeMonth.map((r) => +r.dlmmReturn.toFixed(1)),
          borderColor: C.orange, borderWidth: 2, pointRadius: 0, tension: 0.3, fill: false },
        { label: 'CLMM', data: threeMonth.map((r) => +r.clmmReturn.toFixed(1)),
          borderColor: C.cyan, borderWidth: 1.5, pointRadius: 0, tension: 0.3, fill: false },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: { legend: baseLegend },
      scales: { ...baseScales, y: { ...baseScales.y, ticks: { ...baseScales.y.ticks, callback: (v: any) => v + '%' } } },
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Regime Breakdown — horizontal grouped bars
// ---------------------------------------------------------------------------
export function regimeChart(summaries: HorizonSummary[]) {
  const threeMonth = summaries.find((s) => s.label === '3 Months');
  if (!threeMonth || threeMonth.regimeBreakdown.length === 0) return null;

  const labels = threeMonth.regimeBreakdown.map((r) =>
    r.regime.charAt(0).toUpperCase() + r.regime.slice(1)
  );

  return {
    type: 'bar' as const,
    data: {
      labels,
      datasets: [
        { label: 'MnM Shift', data: threeMonth.regimeBreakdown.map((r) => +r.mnmMedian.toFixed(1)),
          backgroundColor: C.lime + '99', borderColor: C.lime, borderWidth: 1, borderRadius: 6 },
        { label: 'DLMM + Rebal', data: threeMonth.regimeBreakdown.map((r) => +r.dlmmMedian.toFixed(1)),
          backgroundColor: C.orange + '88', borderColor: C.orange, borderWidth: 1, borderRadius: 6 },
        { label: 'CLMM', data: threeMonth.regimeBreakdown.map((r) => +r.clmmMedian.toFixed(1)),
          backgroundColor: C.cyan + '88', borderColor: C.cyan, borderWidth: 1, borderRadius: 6 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y' as const,
      plugins: { legend: baseLegend },
      scales: {
        x: { ...baseScales.y, ticks: { ...baseScales.y.ticks, callback: (v: any) => v + '%' },
             title: { display: true, text: 'Median Return (%)', color: '#888' } },
        y: { ...baseScales.x },
      },
    },
  };
}
