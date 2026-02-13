// ---------------------------------------------------------------------------
// Chart.js Configuration Factories — 11 charts for the backtest results
// Brand: purple #A866DD, lime #B6D162
// ---------------------------------------------------------------------------

import type { HorizonSummary, WindowResult, SensitivityResult, BacktestConfig } from './types';

const C = {
  purple: '#A866DD',
  lime: '#B6D162',
  gray: '#666',
  blue: '#60a5fa',
  green: '#4ade80',
  red: '#f87171',
  orange: '#fb923c',
  cyan: '#22d3ee',
  text: '#e8e8f0',
  limeFill: 'rgba(182,209,98,0.15)',
  limeFillDark: 'rgba(182,209,98,0.30)',
  purpleFill: 'rgba(168,102,221,0.10)',
  greenFill: 'rgba(74,222,128,0.15)',
};

const baseScales = {
  x: { ticks: { color: '#888', maxTicksLimit: 10 }, grid: { color: 'rgba(255,255,255,0.04)' } },
  y: { ticks: { color: '#888' }, grid: { color: 'rgba(255,255,255,0.06)' } },
};

const baseLegend = {
  labels: { color: C.text, usePointStyle: true, pointStyle: 'rectRounded' as const, padding: 16 },
};

// ---------------------------------------------------------------------------
// 1. Advantage Fan Chart
// ---------------------------------------------------------------------------
export function advantageFanChart(summaries: HorizonSummary[]) {
  const active = summaries.filter((s) => s.windowCount > 0);
  const labels = active.map((s) => s.label);

  return {
    type: 'line' as const,
    data: {
      labels,
      datasets: [
        { label: 'P10-P90 range', data: active.map((s) => +s.advantageP90.toFixed(1)), fill: '+1',
          backgroundColor: C.limeFill, borderColor: 'transparent', pointRadius: 0, tension: 0.4, order: 4 },
        { label: '_p10', data: active.map((s) => +s.advantageP10.toFixed(1)),
          backgroundColor: C.limeFill, borderColor: 'transparent', pointRadius: 0, tension: 0.4, fill: false, order: 4 },
        { label: 'P25-P75 range', data: active.map((s) => +s.advantageP75.toFixed(1)), fill: '+1',
          backgroundColor: C.limeFillDark, borderColor: 'transparent', pointRadius: 0, tension: 0.4, order: 3 },
        { label: '_p25', data: active.map((s) => +s.advantageP25.toFixed(1)),
          backgroundColor: C.limeFillDark, borderColor: 'transparent', pointRadius: 0, tension: 0.4, fill: false, order: 3 },
        { label: 'Median advantage', data: active.map((s) => +s.advantageMedian.toFixed(1)),
          borderColor: C.lime, borderWidth: 3, pointRadius: 6, pointBackgroundColor: C.lime,
          pointBorderColor: '#0d0d14', pointBorderWidth: 2, tension: 0.4, fill: false, order: 1 },
        { label: 'Zero (no advantage)', data: active.map(() => 0),
          borderColor: C.gray, borderWidth: 1, borderDash: [6, 4], pointRadius: 0, fill: false, order: 5 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: {
        legend: { ...baseLegend, labels: { ...baseLegend.labels, filter: (item: any) => !item.text.startsWith('_') } },
        tooltip: { callbacks: { label: (ctx: any) => ctx.dataset.label?.startsWith('_') ? '' : `${ctx.dataset.label}: ${ctx.parsed.y} pp` } },
      },
      scales: {
        ...baseScales,
        y: { ...baseScales.y, title: { display: true, text: 'Advantage (percentage points)', color: '#888' },
             ticks: { ...baseScales.y.ticks, callback: (v: any) => (v > 0 ? '+' : '') + v + ' pp' } },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Return Fan Chart
// ---------------------------------------------------------------------------
export function returnFanChart(summaries: HorizonSummary[]) {
  const active = summaries.filter((s) => s.windowCount > 0);
  const labels = active.map((s) => s.label);

  return {
    type: 'line' as const,
    data: {
      labels,
      datasets: [
        { label: 'MnM P10-P90', data: active.map((s) => +s.shiftP90.toFixed(1)), fill: '+1',
          backgroundColor: C.limeFill, borderColor: 'transparent', pointRadius: 0, tension: 0.4, order: 5 },
        { label: '_sp10', data: active.map((s) => +s.shiftP10.toFixed(1)),
          backgroundColor: C.limeFill, borderColor: 'transparent', pointRadius: 0, tension: 0.4, fill: false, order: 5 },
        { label: 'MnM P25-P75', data: active.map((s) => +s.shiftP75.toFixed(1)), fill: '+1',
          backgroundColor: C.limeFillDark, borderColor: 'transparent', pointRadius: 0, tension: 0.4, order: 4 },
        { label: '_sp25', data: active.map((s) => +s.shiftP25.toFixed(1)),
          backgroundColor: C.limeFillDark, borderColor: 'transparent', pointRadius: 0, tension: 0.4, fill: false, order: 4 },
        { label: 'MnM SHIFT (median)', data: active.map((s) => +s.shiftMedian.toFixed(1)),
          borderColor: C.lime, borderWidth: 3, pointRadius: 5, pointBackgroundColor: C.lime,
          pointBorderColor: '#0d0d14', pointBorderWidth: 2, tension: 0.4, fill: false, order: 1 },
        { label: 'STATIC (median)', data: active.map((s) => +s.staticMedian.toFixed(1)),
          borderColor: C.purple, borderWidth: 2.5, pointRadius: 5, pointBackgroundColor: C.purple,
          pointBorderColor: '#0d0d14', pointBorderWidth: 2, borderDash: [8, 4], tension: 0.4, fill: false, order: 2 },
        { label: 'DLMM + Rebalancing', data: active.map((s) => +s.dlmmRebalMedian.toFixed(1)),
          borderColor: C.orange, borderWidth: 2, pointRadius: 4, pointBackgroundColor: C.orange,
          pointBorderColor: '#0d0d14', pointBorderWidth: 2, borderDash: [6, 3], tension: 0.4, fill: false, order: 2.5 },
        { label: 'CLMM (Orca/Uni v3)', data: active.map((s) => +s.clmmMedian.toFixed(1)),
          borderColor: C.cyan, borderWidth: 2, pointRadius: 4, pointBackgroundColor: C.cyan,
          pointBorderColor: '#0d0d14', pointBorderWidth: 2, borderDash: [3, 3], tension: 0.4, fill: false, order: 2.7 },
        { label: 'HOLD (median)', data: active.map((s) => +s.holdMedian.toFixed(1)),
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
        y: { ...baseScales.y, title: { display: true, text: 'Return (%)', color: '#888' },
             ticks: { ...baseScales.y.ticks, callback: (v: any) => v + '%' } },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Win Rate Bars
// ---------------------------------------------------------------------------
export function winRateChart(summaries: HorizonSummary[]) {
  const active = summaries.filter((s) => s.windowCount > 0);
  const labels = active.map((s) => s.label);
  const winRates = active.map((s) => +s.shiftBeatsStaticPct.toFixed(0));
  const dlmmRebalWinRates = active.map((s) => +s.shiftBeatsDlmmRebalPct.toFixed(0));
  const clmmWinRates = active.map((s) => +s.shiftBeatsClmmPct.toFixed(0));
  const holdWinRates = active.map((s) => +s.shiftBeatsHoldPct.toFixed(0));

  return {
    type: 'bar' as const,
    data: {
      labels,
      datasets: [
        { label: 'MnM > STATIC', data: winRates,
          backgroundColor: winRates.map((v) => v >= 80 ? C.green + 'cc' : v >= 50 ? C.lime + '99' : C.red + '99'),
          borderColor: winRates.map((v) => v >= 80 ? C.green : v >= 50 ? C.lime : C.red),
          borderWidth: 1, borderRadius: 6, barPercentage: 0.22, categoryPercentage: 0.9 },
        { label: 'MnM > DLMM+Rebal', data: dlmmRebalWinRates,
          backgroundColor: dlmmRebalWinRates.map((v) => v >= 80 ? C.green + 'cc' : v >= 50 ? C.orange + '99' : C.red + '99'),
          borderColor: C.orange, borderWidth: 1,
          borderRadius: 6, barPercentage: 0.22, categoryPercentage: 0.9 },
        { label: 'MnM > CLMM', data: clmmWinRates,
          backgroundColor: clmmWinRates.map((v) => v >= 80 ? C.green + 'cc' : v >= 50 ? C.cyan + '99' : C.red + '99'),
          borderColor: C.cyan, borderWidth: 1,
          borderRadius: 6, barPercentage: 0.22, categoryPercentage: 0.9 },
        { label: 'MnM > HOLD', data: holdWinRates,
          backgroundColor: C.blue + '66', borderColor: C.blue, borderWidth: 1,
          borderRadius: 6, barPercentage: 0.22, categoryPercentage: 0.9 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: baseLegend },
      scales: {
        ...baseScales,
        y: { ...baseScales.y, min: 0, max: 100,
             ticks: { ...baseScales.y.ticks, stepSize: 25, callback: (v: any) => v + '%' } },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 4. PnL Bars (latest window)
// ---------------------------------------------------------------------------
export function pnlChart(latestWindows: WindowResult[], deposit: number) {
  const labels = latestWindows.map((w) => w.horizon);
  const pnlHold = latestWindows.map((w) => +(deposit * w.holdReturn / 100).toFixed(0));
  const pnlStatic = latestWindows.map((w) => +(deposit * w.staticReturn / 100).toFixed(0));
  const pnlDlmmRebal = latestWindows.map((w) => +(deposit * w.dlmmRebalReturn / 100).toFixed(0));
  const pnlClmm = latestWindows.map((w) => +(deposit * w.clmmReturn / 100).toFixed(0));
  const pnlShift = latestWindows.map((w) => +(deposit * w.shiftReturn / 100).toFixed(0));

  return {
    type: 'bar' as const,
    data: {
      labels,
      datasets: [
        { label: 'HOLD PnL', data: pnlHold,
          backgroundColor: pnlHold.map((v) => v >= 0 ? C.gray + '66' : C.red + '44'),
          borderColor: C.gray, borderWidth: 1, borderRadius: 6, barPercentage: 0.18, categoryPercentage: 0.92 },
        { label: 'STATIC PnL', data: pnlStatic,
          backgroundColor: pnlStatic.map((v) => v >= 0 ? C.purple + '88' : C.red + '66'),
          borderColor: C.purple, borderWidth: 1, borderRadius: 6, barPercentage: 0.18, categoryPercentage: 0.92 },
        { label: 'DLMM+Rebal PnL', data: pnlDlmmRebal,
          backgroundColor: pnlDlmmRebal.map((v) => v >= 0 ? C.orange + '88' : C.red + '66'),
          borderColor: C.orange, borderWidth: 1, borderRadius: 6, barPercentage: 0.18, categoryPercentage: 0.92 },
        { label: 'CLMM PnL', data: pnlClmm,
          backgroundColor: pnlClmm.map((v) => v >= 0 ? C.cyan + '88' : C.red + '66'),
          borderColor: C.cyan, borderWidth: 1, borderRadius: 6, barPercentage: 0.18, categoryPercentage: 0.92 },
        { label: 'MnM SHIFT PnL', data: pnlShift,
          backgroundColor: pnlShift.map((v) => v >= 0 ? C.lime + '99' : C.red + '88'),
          borderColor: C.lime, borderWidth: 2, borderRadius: 6, barPercentage: 0.18, categoryPercentage: 0.92 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: baseLegend },
      scales: {
        ...baseScales,
        y: { ...baseScales.y,
          ticks: { ...baseScales.y.ticks, callback: (v: any) => (v >= 0 ? '+$' : '-$') + Math.abs(v).toLocaleString() },
          title: { display: true, text: 'Profit / Loss (USD)', color: '#888' },
        },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 5. Rolling 3M Returns (line)
// ---------------------------------------------------------------------------
export function rolling3MReturnsChart(results: WindowResult[]) {
  const threeMonth = results.filter((r) => r.horizon === '3 Months');
  const labels = threeMonth.map((r) => r.startDate);

  return {
    type: 'line' as const,
    data: {
      labels,
      datasets: [
        { label: 'MnM SHIFT', data: threeMonth.map((r) => +r.shiftReturn.toFixed(1)),
          borderColor: C.lime, borderWidth: 2, pointRadius: 0, tension: 0.3,
          fill: '+1', backgroundColor: C.greenFill },
        { label: 'STATIC', data: threeMonth.map((r) => +r.staticReturn.toFixed(1)),
          borderColor: C.purple, borderWidth: 2, pointRadius: 0, tension: 0.3, fill: false },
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
// 6. Rolling 3M Spread (line with fill)
// ---------------------------------------------------------------------------
export function rolling3MSpreadChart(results: WindowResult[]) {
  const threeMonth = results.filter((r) => r.horizon === '3 Months');
  const labels = threeMonth.map((r) => r.startDate);

  return {
    type: 'line' as const,
    data: {
      labels,
      datasets: [
        { label: 'MnM Advantage', data: threeMonth.map((r) => +(r.shiftReturn - r.staticReturn).toFixed(1)),
          borderColor: C.lime, borderWidth: 2, pointRadius: 0, tension: 0.3,
          fill: { target: 'origin', above: C.greenFill, below: 'rgba(248,113,113,0.12)' } },
        { label: 'Zero', data: threeMonth.map(() => 0),
          borderColor: C.gray, borderWidth: 1, borderDash: [4, 4], pointRadius: 0, fill: false },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: { legend: { ...baseLegend, labels: { ...baseLegend.labels, filter: (item: any) => item.text !== 'Zero' } } },
      scales: { ...baseScales,
        y: { ...baseScales.y, title: { display: true, text: 'Spread (pp)', color: '#888' },
             ticks: { ...baseScales.y.ticks, callback: (v: any) => (v > 0 ? '+' : '') + v } } },
    },
  };
}

// ---------------------------------------------------------------------------
// 7. Regime Return (horizontal bar)
// ---------------------------------------------------------------------------
export function regimeReturnChart(summaries: HorizonSummary[]) {
  const threeMonth = summaries.find((s) => s.label === '3 Months');
  if (!threeMonth || threeMonth.regimeBreakdown.length === 0) return null;

  const labels = threeMonth.regimeBreakdown.map((r) => r.regime);

  return {
    type: 'bar' as const,
    data: {
      labels,
      datasets: [
        { label: 'MnM SHIFT', data: threeMonth.regimeBreakdown.map((r) => +r.shiftMedianReturn.toFixed(1)),
          backgroundColor: C.lime + '99', borderColor: C.lime, borderWidth: 1, borderRadius: 6 },
        { label: 'STATIC', data: threeMonth.regimeBreakdown.map((r) => +r.staticMedianReturn.toFixed(1)),
          backgroundColor: C.purple + '99', borderColor: C.purple, borderWidth: 1, borderRadius: 6 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y' as const,
      plugins: { legend: baseLegend },
      scales: {
        x: { ...baseScales.y, ticks: { ...baseScales.y.ticks, callback: (v: any) => v + '%' } },
        y: { ...baseScales.x },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 8. Regime Win Rate (polar area)
// ---------------------------------------------------------------------------
export function regimeWinRateChart(summaries: HorizonSummary[]) {
  const threeMonth = summaries.find((s) => s.label === '3 Months');
  if (!threeMonth || threeMonth.regimeBreakdown.length === 0) return null;

  return {
    type: 'polarArea' as const,
    data: {
      labels: threeMonth.regimeBreakdown.map((r) => r.regime),
      datasets: [{
        data: threeMonth.regimeBreakdown.map((r) => +r.shiftWinRate.toFixed(0)),
        backgroundColor: [C.green + '88', C.lime + '88', C.blue + '88', C.purple + '88'],
        borderColor: [C.green, C.lime, C.blue, C.purple],
        borderWidth: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { ...baseLegend, position: 'bottom' as const } },
      scales: {
        r: { min: 0, max: 100, grid: { color: 'rgba(255,255,255,0.06)' },
             ticks: { color: '#888', stepSize: 25, callback: (v: any) => v + '%', backdropColor: 'transparent' },
             pointLabels: { color: C.text } },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 9. Sensitivity 3M (bar + HOLD line)
// ---------------------------------------------------------------------------
export function sensitivity3MChart(sensitivity: SensitivityResult[]) {
  if (sensitivity.length === 0) return null;
  const labels = sensitivity.map((s) => s.poolShareLabel);
  const shift = sensitivity.map((s) => +s.threeMonthShiftMedian.toFixed(1));
  const stat = sensitivity.map((s) => +s.threeMonthStaticMedian.toFixed(1));
  const hold = sensitivity.map((s) => +s.threeMonthHoldMedian.toFixed(1));

  return {
    type: 'bar' as const,
    data: {
      labels,
      datasets: [
        { label: 'MnM SHIFT', data: shift,
          backgroundColor: shift.map((v) => v >= 0 ? C.lime + '99' : C.red + '66'),
          borderColor: C.lime, borderWidth: 2, borderRadius: 6, barPercentage: 0.35, categoryPercentage: 0.85, order: 2 },
        { label: 'STATIC', data: stat,
          backgroundColor: stat.map((v) => v >= 0 ? C.purple + '88' : C.red + '44'),
          borderColor: C.purple, borderWidth: 1, borderRadius: 6, barPercentage: 0.35, categoryPercentage: 0.85, order: 3 },
        { label: 'HOLD (baseline)', data: hold,
          type: 'line' as const, borderColor: C.gray, borderWidth: 2, borderDash: [6, 4],
          pointRadius: 0, fill: false, order: 1 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: { legend: baseLegend },
      scales: {
        ...baseScales,
        y: { ...baseScales.y, ticks: { ...baseScales.y.ticks, callback: (v: any) => v + '%' },
             title: { display: true, text: 'Median Return (%)', color: '#888' } },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 10. Sensitivity 1Y (bar + HOLD line)
// ---------------------------------------------------------------------------
export function sensitivity1YChart(sensitivity: SensitivityResult[]) {
  if (sensitivity.length === 0) return null;
  const labels = sensitivity.map((s) => s.poolShareLabel);
  const shift = sensitivity.map((s) => +s.oneYearShiftMedian.toFixed(1));
  const stat = sensitivity.map((s) => +s.oneYearStaticMedian.toFixed(1));
  const hold = sensitivity.map((s) => +s.oneYearHoldMedian.toFixed(1));

  return {
    type: 'bar' as const,
    data: {
      labels,
      datasets: [
        { label: 'MnM SHIFT', data: shift,
          backgroundColor: shift.map((v) => v >= 0 ? C.lime + '99' : C.red + '66'),
          borderColor: C.lime, borderWidth: 2, borderRadius: 6, barPercentage: 0.35, categoryPercentage: 0.85, order: 2 },
        { label: 'STATIC', data: stat,
          backgroundColor: stat.map((v) => v >= 0 ? C.purple + '88' : C.red + '44'),
          borderColor: C.purple, borderWidth: 1, borderRadius: 6, barPercentage: 0.35, categoryPercentage: 0.85, order: 3 },
        { label: 'HOLD (baseline)', data: hold,
          type: 'line' as const, borderColor: C.gray, borderWidth: 2, borderDash: [6, 4],
          pointRadius: 0, fill: false, order: 1 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: { legend: baseLegend },
      scales: {
        ...baseScales,
        y: { ...baseScales.y, ticks: { ...baseScales.y.ticks, callback: (v: any) => v + '%' },
             title: { display: true, text: 'Median Return (%)', color: '#888' } },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 11. Sensitivity Win Rate (bar)
// ---------------------------------------------------------------------------
export function sensitivityWinRateChart(sensitivity: SensitivityResult[]) {
  if (sensitivity.length === 0) return null;
  const labels = sensitivity.map((s) => s.poolShareLabel);
  const win3m = sensitivity.map((s) => +s.threeMonthWinRate.toFixed(0));
  const win1y = sensitivity.map((s) => +s.oneYearWinRate.toFixed(0));

  return {
    type: 'bar' as const,
    data: {
      labels,
      datasets: [
        { label: '3-Month Win Rate', data: win3m,
          backgroundColor: win3m.map((v) => v >= 80 ? C.green + 'cc' : v >= 50 ? C.lime + '99' : C.red + '99'),
          borderColor: win3m.map((v) => v >= 80 ? C.green : v >= 50 ? C.lime : C.red),
          borderWidth: 1, borderRadius: 6, barPercentage: 0.4, categoryPercentage: 0.85 },
        { label: '1-Year Win Rate', data: win1y,
          backgroundColor: win1y.map((v) => v >= 80 ? C.green + 'cc' : v >= 50 ? C.blue + '99' : C.red + '99'),
          borderColor: win1y.map((v) => v >= 80 ? C.green : v >= 50 ? C.blue : C.red),
          borderWidth: 1, borderRadius: 6, barPercentage: 0.4, categoryPercentage: 0.85 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: baseLegend },
      scales: {
        ...baseScales,
        y: { ...baseScales.y, min: 0, max: 100,
             ticks: { ...baseScales.y.ticks, stepSize: 25, callback: (v: any) => v + '%' } },
      },
    },
  };
}
