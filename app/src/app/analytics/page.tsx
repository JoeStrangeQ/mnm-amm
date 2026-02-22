'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { usePool } from '@/hooks/usePool';
import { useBinArray } from '@/hooks/useBinArray';
import { DEMO_POOL_ADDRESS, KNOWN_DECIMALS } from '@/lib/constants';
import { formatBN, formatPriceNumber, getTokenSymbol } from '@/lib/format';
import { formatBinStep } from '@/lib/pool-registry';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import { binIdToBinArrayIndex } from '@sdk/pda';
import { PublicKey } from '@solana/web3.js';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
} from '@/lib/shift-mode';

function StatCard({
  label,
  value,
  sub,
  accent = false,
  delay = '0ms',
  icon,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;
  delay?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div
      className="animate-slide-up"
      style={{ animationDelay: delay, animationFillMode: 'both' }}
    >
      <Card variant="glass">
        <div className="flex items-start justify-between mb-2">
          <div className="text-xs text-m-text-tertiary uppercase tracking-wider">
            {label}
          </div>
          {icon && (
            <div className="text-m-text-tertiary">{icon}</div>
          )}
        </div>
        <div
          className={`text-2xl font-mono tabular-nums font-semibold stat-value ${
            accent ? 'text-m-accent' : 'text-m-text-primary'
          }`}
        >
          {value}
        </div>
        {sub && (
          <div className="text-xs text-m-text-tertiary mt-1">{sub}</div>
        )}
      </Card>
    </div>
  );
}

function LiquidityBar({
  label,
  value,
  max,
  color,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
}) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  return (
    <div className="flex items-center gap-3">
      <span className="text-xs text-m-text-tertiary w-20 shrink-0">{label}</span>
      <div className="flex-1 h-2 rounded-full bg-white/[0.04] overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-flow"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
      <span className="text-xs font-mono tabular-nums text-m-text-secondary w-24 text-right">
        {value.toLocaleString()}
      </span>
    </div>
  );
}

export default function AnalyticsDashboard() {
  // Don't try to load pool if no demo address is configured
  const { pool, loading, error } = usePool(DEMO_POOL_ADDRESS || 'skip');

  const poolKey = useMemo(() => {
    if (!DEMO_POOL_ADDRESS) return null;
    try {
      return new PublicKey(DEMO_POOL_ADDRESS);
    } catch {
      return null;
    }
  }, []);

  const binArrayIndex = useMemo(() => {
    if (!pool) return null;
    return binIdToBinArrayIndex(pool.activeBinId);
  }, [pool]);

  const { binArray } = useBinArray(poolKey, binArrayIndex);

  const activeBinPrice = useMemo(() => {
    if (!pool) return 0;
    const priceQ64 = getPriceFromBinId(pool.activeBinId, pool.binStep);
    const decX = KNOWN_DECIMALS[pool.tokenMintX.toBase58()] ?? 9;
    const decY = KNOWN_DECIMALS[pool.tokenMintY.toBase58()] ?? 6;
    return priceToDecimal(priceQ64) * Math.pow(10, decX - decY);
  }, [pool]);

  const symbolX = pool
    ? getTokenSymbol(pool.tokenMintX.toBase58())
    : 'Unknown';
  const symbolY = pool
    ? getTokenSymbol(pool.tokenMintY.toBase58())
    : 'Unknown';

  // Compute bin distribution stats
  const binStats = useMemo(() => {
    if (!binArray) return null;
    let activeBins = 0;
    let totalX = 0;
    let totalY = 0;
    let maxLiq = 0;
    let shiftX = 0;
    let shiftY = 0;
    const distribution: { binId: number; liqX: number; liqY: number }[] = [];

    for (let i = 0; i < 64; i++) {
      const bin = binArray.bins[i];
      const lx = typeof bin.liquidityX === 'number' ? bin.liquidityX : Number(bin.liquidityX);
      const ly = typeof bin.liquidityY === 'number' ? bin.liquidityY : Number(bin.liquidityY);
      const sx = typeof bin.shiftLiquidityX === 'number' ? bin.shiftLiquidityX : Number(bin.shiftLiquidityX);
      const sy = typeof bin.shiftLiquidityY === 'number' ? bin.shiftLiquidityY : Number(bin.shiftLiquidityY);
      if (lx > 0 || ly > 0) {
        activeBins++;
        totalX += lx;
        totalY += ly;
        shiftX += sx;
        shiftY += sy;
        const total = lx + ly;
        if (total > maxLiq) maxLiq = total;
        const arrayBase = binArray.index * 64;
        distribution.push({ binId: arrayBase + i, liqX: lx, liqY: ly });
      }
    }
    return { activeBins, totalX, totalY, maxLiq, shiftX, shiftY, distribution };
  }, [binArray]);

  return (
    <div className="max-w-5xl mx-auto">
      <div
        className="mb-8 animate-slide-up"
        style={{ animationDelay: '0ms', animationFillMode: 'both' }}
      >
        <h1 className="text-3xl font-heading font-bold text-m-text-primary mb-2">
          Analytics
        </h1>
        <p className="text-m-text-secondary">
          Pool performance and liquidity metrics
        </p>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rounded-xl border border-white/[0.06] overflow-hidden h-24">
              <div className="animate-shimmer h-full w-full" />
            </div>
          ))}
        </div>
      ) : error || !pool || !DEMO_POOL_ADDRESS ? (
        <Card className="text-center py-12">
          <div className="flex flex-col items-center max-w-md mx-auto">
            <div className="w-16 h-16 rounded-full bg-white/[0.05] border border-white/[0.08] flex items-center justify-center mb-6">
              <svg className="w-7 h-7 text-m-text-tertiary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
              </svg>
            </div>
            <h2 className="text-m-text-primary font-heading font-semibold text-lg mb-2">
              Select a Pool
            </h2>
            <p className="text-m-text-secondary text-sm mb-6 text-center">
              {!DEMO_POOL_ADDRESS
                ? 'Visit a pool page to view analytics, or browse pools to find one to analyze.'
                : error || 'Unable to load pool data. The configured pool may not exist.'}
            </p>
            <Link
              href="/pools"
              className="inline-flex items-center gap-2 px-4 py-2 bg-m-accent text-white rounded-xl hover:bg-m-accent/90 transition-colors text-sm font-medium"
            >
              Browse Pools
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
              </svg>
            </Link>
          </div>
        </Card>
      ) : (
        <>
          {/* ── Top Stats Grid ──────────────────────── */}
          <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            <StatCard
              label="Active Price"
              value={formatPriceNumber(activeBinPrice)}
              sub={`${symbolX} per ${symbolY}`}
              accent
              delay="100ms"
              icon={<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2 14h12M4 10v4M8 6v8M12 2v12"/></svg>}
            />
            <StatCard
              label="Active Bin"
              value={`#${pool.activeBinId}`}
              sub={formatBinStep(pool.binStep)}
              delay="150ms"
              icon={<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M6 2v12M10 2v12M2 6h12M2 10h12"/></svg>}
            />
            <StatCard
              label="Protocol Fees"
              value={`${(pool.protocolFeeBps / 100).toFixed(2)}%`}
              sub={`LP: ${(pool.lpFeeBps / 100).toFixed(2)}%`}
              delay="200ms"
              icon={<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="6" cy="8" r="4"/><path d="M10 4a4 4 0 0 1 0 8"/></svg>}
            />
            <StatCard
              label="Total Fee"
              value={`${((pool.protocolFeeBps + pool.lpFeeBps) / 100).toFixed(2)}%`}
              sub="Protocol + LP"
              delay="250ms"
              icon={<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M13 3L3 13"/><circle cx="4.5" cy="4.5" r="1.5"/><circle cx="11.5" cy="11.5" r="1.5"/></svg>}
            />
          </div>

          {/* ── Pool Config ─────────────────────────── */}
          <div
            className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8 animate-slide-up"
            style={{ animationDelay: '300ms', animationFillMode: 'both' }}
          >
            <Card>
              <h3 className="text-sm font-heading font-semibold text-m-text-primary mb-4">
                Pool Configuration
              </h3>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-m-text-tertiary">Token X</span>
                  <span className="font-mono text-m-accent">{symbolX}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-m-text-tertiary">Token Y</span>
                  <span className="font-mono text-m-accent-hot">{symbolY}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-m-text-tertiary">Bin Step</span>
                  <span className="font-mono text-m-text-primary">{formatBinStep(pool.binStep)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-m-text-tertiary">Status</span>
                  <Badge variant={pool.isPaused ? 'error' : 'success'} dot={!pool.isPaused}>
                    {pool.isPaused ? 'Paused' : 'Active'}
                  </Badge>
                </div>
                <div className="flex justify-between">
                  <span className="text-m-text-tertiary">Shift</span>
                  <Badge variant={shiftModeBadgeVariant(pool.shiftDefaultMode)} dot={pool.shiftEnabled === 1}>
                    {pool.shiftEnabled ? shiftModeLabel(pool.shiftDefaultMode) : 'Disabled'}
                  </Badge>
                </div>
              </div>
            </Card>

            <Card>
              <h3 className="text-sm font-heading font-semibold text-m-text-primary mb-4">
                Accumulated Protocol Fees
              </h3>
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between items-baseline mb-1">
                    <span className="text-xs text-m-text-tertiary">{symbolX}</span>
                    <span className="font-mono tabular-nums text-m-accent text-lg">
                      {formatBN(pool.protocolFeesX)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/[0.04] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-m-accent/60"
                      style={{ width: pool.protocolFeesX.isZero() ? '0%' : '100%' }}
                    />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between items-baseline mb-1">
                    <span className="text-xs text-m-text-tertiary">{symbolY}</span>
                    <span className="font-mono tabular-nums text-m-accent-hot text-lg">
                      {formatBN(pool.protocolFeesY)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/[0.04] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-m-accent-hot/60"
                      style={{ width: pool.protocolFeesY.isZero() ? '0%' : '100%' }}
                    />
                  </div>
                </div>
              </div>
            </Card>
          </div>

          {/* ── Liquidity Breakdown ─────────────────── */}
          {binStats && (
            <div
              className="animate-slide-up"
              style={{ animationDelay: '400ms', animationFillMode: 'both' }}
            >
              <Card>
                <h3 className="text-sm font-heading font-semibold text-m-text-primary mb-4">
                  Liquidity Breakdown — Bin Array {binArray?.index}
                </h3>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                  <div>
                    <div className="text-xs text-m-text-tertiary mb-1">Active Bins</div>
                    <div className="text-lg font-mono tabular-nums text-m-text-primary">
                      {binStats.activeBins} <span className="text-m-text-tertiary text-sm">/ 64</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-m-text-tertiary mb-1">Total {symbolX}</div>
                    <div className="text-lg font-mono tabular-nums text-m-accent">
                      {binStats.totalX.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-m-text-tertiary mb-1">Total {symbolY}</div>
                    <div className="text-lg font-mono tabular-nums text-m-accent-hot">
                      {binStats.totalY.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-m-text-tertiary mb-1">Shift Liquidity</div>
                    <div className="text-lg font-mono tabular-nums text-m-text-primary">
                      {(binStats.shiftX + binStats.shiftY).toLocaleString()}
                    </div>
                  </div>
                </div>

                {/* Per-bin distribution bars */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-3 mb-2">
                    <span className="text-xs text-m-text-tertiary w-20">Bin</span>
                    <div className="flex-1 flex gap-2">
                      <div className="flex items-center gap-1">
                        <div className="w-2 h-2 rounded-full bg-m-accent" />
                        <span className="text-xs text-m-text-tertiary">{symbolX}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <div className="w-2 h-2 rounded-full bg-m-accent-hot" />
                        <span className="text-xs text-m-text-tertiary">{symbolY}</span>
                      </div>
                    </div>
                  </div>
                  {binStats.distribution.map((d) => (
                    <div key={d.binId} className="flex items-center gap-3">
                      <span className={`text-xs font-mono w-20 shrink-0 ${
                        pool.activeBinId === d.binId ? 'text-m-accent font-semibold' : 'text-m-text-tertiary'
                      }`}>
                        {d.binId}{pool.activeBinId === d.binId ? ' *' : ''}
                      </span>
                      <div className="flex-1 flex gap-0.5 h-3">
                        {d.liqX > 0 && (
                          <div
                            className="h-full rounded-l bg-m-accent/70"
                            style={{ width: `${(d.liqX / binStats.maxLiq) * 100}%` }}
                          />
                        )}
                        {d.liqY > 0 && (
                          <div
                            className={`h-full bg-m-accent-hot/70 ${d.liqX === 0 ? 'rounded-l' : ''} rounded-r`}
                            style={{ width: `${(d.liqY / binStats.maxLiq) * 100}%` }}
                          />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}

          {/* ── Pool Totals ─────────────────────────── */}
          <div
            className="grid grid-cols-2 gap-4 mt-8 animate-slide-up"
            style={{ animationDelay: '500ms', animationFillMode: 'both' }}
          >
            <StatCard
              label={`Total ${symbolX} Liquidity`}
              value={formatBN(pool.totalLiquidityX)}
              sub="Across all bins"
            />
            <StatCard
              label={`Total ${symbolY} Liquidity`}
              value={formatBN(pool.totalLiquidityY)}
              sub="Across all bins"
            />
          </div>
        </>
      )}
    </div>
  );
}
