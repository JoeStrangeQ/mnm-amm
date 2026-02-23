'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useAllPools } from '@/hooks/useAllPools';
import type { PoolEntry } from '@/hooks/useAllPools';
import { formatAddress, formatBN, formatPriceNumber, formatTvl, formatTokenAmount, getTokenSymbol } from '@/lib/format';
import { useTokenMeta } from '@/hooks/useTokenMeta';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import { KNOWN_DECIMALS } from '@/lib/constants';
import { getFeeTierByBinStep, formatBinStep } from '@/lib/pool-registry';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
} from '@/lib/shift-mode';
import { CreatePoolModal } from '@/components/pool/CreatePoolModal';
import { TokenLogo, TOKEN_COLORS, DEFAULT_GRADIENT } from '@/components/ui/TokenLogo';

/* ------------------------------------------------------------------ */
/*  Shimmer skeleton                                                  */
/* ------------------------------------------------------------------ */

function PoolRowSkeleton() {
  return (
    <div className="glass-card rounded-xl p-5">
      <div className="flex items-center gap-4">
        <div className="relative flex items-center">
          <div className="w-10 h-10 rounded-full bg-white/[0.04] border border-white/[0.08] animate-shimmer" />
          <div className="w-10 h-10 rounded-full bg-white/[0.04] border border-white/[0.08] animate-shimmer -ml-3" />
        </div>
        <div className="flex-1">
          <div className="h-5 w-36 bg-white/[0.04] rounded animate-shimmer mb-2" />
          <div className="flex items-center gap-3">
            <div className="h-3 w-24 bg-white/[0.04] rounded animate-shimmer" />
            <div className="hidden sm:block h-1 w-20 bg-white/[0.04] rounded-full animate-shimmer" />
          </div>
        </div>
        <div className="hidden sm:flex items-center gap-6">
          <div className="h-4 w-16 bg-white/[0.04] rounded animate-shimmer" />
          <div className="h-4 w-14 bg-white/[0.04] rounded animate-shimmer" />
          <div className="h-4 w-14 bg-white/[0.04] rounded animate-shimmer" />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Pool row (inline data — no extra usePool call)                    */
/* ------------------------------------------------------------------ */

function PoolRow({ entry }: { entry: PoolEntry }) {
  const pool = entry.account;
  const address = entry.address.toBase58();

  const metaX = useTokenMeta(pool.tokenMintX.toBase58());
  const metaY = useTokenMeta(pool.tokenMintY.toBase58());
  const symbolX = metaX.symbol;
  const symbolY = metaY.symbol;
  const priceQ64 = getPriceFromBinId(pool.activeBinId, pool.binStep);
  const decX = KNOWN_DECIMALS[pool.tokenMintX.toBase58()] ?? 9;
  const decY = KNOWN_DECIMALS[pool.tokenMintY.toBase58()] ?? 6;
  const price = priceToDecimal(priceQ64) * Math.pow(10, decX - decY);
  const tier = getFeeTierByBinStep(pool.binStep);

  const upperX = symbolX.toUpperCase();
  const upperY = symbolY.toUpperCase();
  const [cX1] = TOKEN_COLORS[upperX] || DEFAULT_GRADIENT;
  const [cY1] = TOKEN_COLORS[upperY] || DEFAULT_GRADIENT;

  // Liquidity amounts (human-readable)
  const dX = pool.tokenMintX.toBase58() === 'So11111111111111111111111111111111' ? 9 : 6;
  const dY = pool.tokenMintY.toBase58() === 'So11111111111111111111111111111111' ? 9 : 6;
  const amtX = pool.totalLiquidityX.toNumber() / Math.pow(10, dX);
  const amtY = pool.totalLiquidityY.toNumber() / Math.pow(10, dY);
  const total = amtX + amtY;

  return (
    <Link href={`/pool/${address}`}>
      <div className="glass-card rounded-xl p-3 md:p-5 hover:-translate-y-0.5 transition-all duration-flow ease-flow group hover:border-white/[0.12]">
        <div className="flex items-center justify-between min-w-0">
          <div className="flex items-center gap-4">
            {/* Overlapping token logos with glow */}
            <div className="relative flex items-center">
              <div
                className="absolute inset-0 blur-xl opacity-30 rounded-full"
                style={{
                  background: `linear-gradient(135deg, ${cX1}, ${cY1})`,
                  width: 56,
                  height: 40,
                  top: 0,
                  left: -4,
                }}
              />
              <div className="relative z-10">
                <TokenLogo symbol={symbolX} size="lg" />
              </div>
              <div className="relative z-20 -ml-3">
                <TokenLogo symbol={symbolY} size="lg" />
              </div>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-m-text-primary font-heading font-bold text-lg leading-tight">
                  {symbolX} / {symbolY}
                </span>
                {/* Status dot */}
                <span
                  className={`w-2 h-2 rounded-full flex-shrink-0 ${
                    pool.isPaused ? 'bg-m-accent-warn' : 'bg-emerald-400'
                  }`}
                  title={pool.isPaused ? 'Paused' : 'Active'}
                />
                {tier && (
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${
                    tier.binStep === 1 ? 'bg-blue-500/10 text-blue-400' :
                    tier.binStep === 10 ? 'bg-cyan-500/10 text-cyan-400' :
                    tier.binStep === 50 ? 'bg-purple-500/10 text-purple-400' :
                    tier.binStep === 100 ? 'bg-orange-500/10 text-orange-400' :
                    'bg-red-500/10 text-red-400'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${
                      tier.binStep === 1 ? 'bg-blue-400' :
                      tier.binStep === 10 ? 'bg-cyan-400' :
                      tier.binStep === 50 ? 'bg-purple-400' :
                      tier.binStep === 100 ? 'bg-orange-400' :
                      'bg-red-400'
                    }`} />
                    {tier.label}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 mt-1">
                <span className="text-xs font-mono text-m-text-tertiary">
                  {formatAddress(address)}
                </span>
                {/* TVL amounts */}
                {total > 0 && (
                  <div className="hidden sm:flex items-center gap-2">
                    <span className="text-[10px] font-mono text-m-text-tertiary">
                      {amtX < 0.01 ? '<0.01' : amtX < 1000 ? amtX.toFixed(2) : `${(amtX/1000).toFixed(1)}k`} {symbolX}
                    </span>
                    <span className="text-[10px] text-white/20">·</span>
                    <span className="text-[10px] font-mono text-m-text-tertiary">
                      {amtY < 0.01 ? '<0.01' : amtY < 1000 ? amtY.toFixed(2) : `${(amtY/1000).toFixed(1)}k`} {symbolY}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 md:gap-6 min-w-0">
            <div className="text-right hidden sm:block">
              <div className="text-xs text-m-text-tertiary mb-0.5">Price</div>
              <div className="text-sm font-mono tabular-nums text-m-text-primary">
                {formatPriceNumber(price)}
              </div>
            </div>
            <div className="text-right hidden md:block">
              <div className="text-xs text-m-text-tertiary mb-0.5">Fee Tier</div>
              <div className="text-sm font-mono text-m-text-primary">{formatBinStep(pool.binStep)}</div>
            </div>
            <div className="text-right hidden lg:block">
              <div className="text-xs text-m-text-tertiary mb-0.5">TVL</div>
              <div className="text-sm font-mono text-m-text-primary">
                {formatTokenAmount(pool.totalLiquidityX)} / {formatTokenAmount(pool.totalLiquidityY)}
              </div>
            </div>
            <div className="text-right flex-shrink-0">
              <div className="text-xs text-m-text-tertiary mb-0.5">Shift</div>
              <Badge variant={shiftModeBadgeVariant(pool.shiftDefaultMode)} dot={pool.shiftEnabled === 1}>
                <span className="hidden sm:inline">{shiftModeLabel(pool.shiftDefaultMode)}</span>
                <span className="sm:hidden">{shiftModeLabel(pool.shiftDefaultMode).charAt(0)}</span>
              </Badge>
            </div>
            <div className="text-m-text-tertiary group-hover:text-m-text-secondary transition-colors flex-shrink-0">
              &rarr;
            </div>
          </div>
        </div>
      </div>
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/*  Pool group (collapsible header for same-token-pair pools)         */
/* ------------------------------------------------------------------ */

interface PoolGroup {
  key: string; // "mintX-mintY"
  symbolX: string;
  symbolY: string;
  pools: PoolEntry[];
}

function groupPools(pools: PoolEntry[]): PoolGroup[] {
  const map = new Map<string, PoolGroup>();
  for (const entry of pools) {
    const mintX = entry.account.tokenMintX.toBase58();
    const mintY = entry.account.tokenMintY.toBase58();
    // Canonical key: sorted so order doesn't matter
    const [a, b] = [mintX, mintY].sort();
    const key = `${a}-${b}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        symbolX: getTokenSymbol(mintX),
        symbolY: getTokenSymbol(mintY),
        pools: [],
      });
    }
    map.get(key)!.pools.push(entry);
  }
  return Array.from(map.values());
}

function PoolGroupSection({ group }: { group: PoolGroup }) {
  const isSingle = group.pools.length === 1;
  const [expanded, setExpanded] = useState(isSingle);

  if (isSingle) {
    return <PoolRow entry={group.pools[0]} />;
  }

  const upperX = group.symbolX.toUpperCase();
  const upperY = group.symbolY.toUpperCase();
  const [cX1] = TOKEN_COLORS[upperX] || DEFAULT_GRADIENT;
  const [cY1] = TOKEN_COLORS[upperY] || DEFAULT_GRADIENT;

  return (
    <div>
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full glass-card rounded-xl p-3 md:p-5 hover:border-white/[0.12] transition-all duration-flow ease-flow text-left"
      >
        <div className="flex items-center gap-4">
          <div className="relative flex items-center">
            <div
              className="absolute inset-0 blur-xl opacity-30 rounded-full"
              style={{
                background: `linear-gradient(135deg, ${cX1}, ${cY1})`,
                width: 56, height: 40, top: 0, left: -4,
              }}
            />
            <div className="relative z-10">
              <TokenLogo symbol={group.symbolX} size="lg" />
            </div>
            <div className="relative z-20 -ml-3">
              <TokenLogo symbol={group.symbolY} size="lg" />
            </div>
          </div>
          <span className="text-m-text-primary font-heading font-bold text-lg">
            {group.symbolX} / {group.symbolY}
          </span>
          <Badge variant="default">
            {group.pools.length} pools
          </Badge>
          <div className="ml-auto text-m-text-tertiary">
            <svg
              className={`w-5 h-5 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
              fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
            </svg>
          </div>
        </div>
      </button>
      {expanded && (
        <div className="ml-6 mt-1 space-y-2 border-l border-white/[0.06] pl-4">
          {group.pools.map((entry) => (
            <PoolRow key={entry.address.toBase58()} entry={entry} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Hide-empty toggle                                                 */
/* ------------------------------------------------------------------ */

const HIDE_EMPTY_KEY = 'mnm-hide-empty-pools';

function useHideEmpty() {
  const [hideEmpty, setHideEmpty] = useState(true);

  useEffect(() => {
    const stored = localStorage.getItem(HIDE_EMPTY_KEY);
    if (stored !== null) setHideEmpty(stored === 'true');
  }, []);

  const toggle = () => {
    setHideEmpty((prev) => {
      const next = !prev;
      localStorage.setItem(HIDE_EMPTY_KEY, String(next));
      return next;
    });
  };

  return { hideEmpty, toggle };
}

/* ------------------------------------------------------------------ */
/*  Page                                                              */
/* ------------------------------------------------------------------ */

export default function PoolExplorer() {
  const { pools, loading, error, refresh } = useAllPools();
  const [modalOpen, setModalOpen] = useState(false);
  const { hideEmpty, toggle: toggleHideEmpty } = useHideEmpty();

  const filteredPools = useMemo(() => {
    if (!hideEmpty) return pools;
    return pools.filter(
      (p) => !p.account.totalLiquidityX.isZero() || !p.account.totalLiquidityY.isZero()
    );
  }, [pools, hideEmpty]);

  const groups = useMemo(() => groupPools(filteredPools), [filteredPools]);

  return (
    <div className="max-w-4xl mx-auto">
      {/* Header */}
      <div
        className="mb-8 animate-slide-up"
        style={{ animationDelay: '0ms', animationFillMode: 'both' }}
      >
        <div className="flex items-center justify-between mb-2">
          <h1 className="text-3xl font-heading font-bold text-m-text-primary">
            Pool Explorer
          </h1>
          <Button
            onClick={() => setModalOpen(true)}
            icon={
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
            }
          >
            Create Pool
          </Button>
        </div>
        <p className="text-m-text-secondary">
          Browse active MnM AMM pools
        </p>
      </div>

      {/* Toolbar: Hide empty toggle */}
      {!loading && !error && pools.length > 0 && (
        <div
          className="flex items-center justify-end gap-3 mb-4 animate-slide-up"
          style={{ animationDelay: '100ms', animationFillMode: 'both' }}
        >
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <span className="text-sm text-m-text-secondary">Hide empty</span>
            <button
              role="switch"
              aria-checked={hideEmpty}
              onClick={toggleHideEmpty}
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-200 ${
                hideEmpty ? 'bg-m-accent-primary' : 'bg-white/[0.08]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform duration-200 ${
                  hideEmpty ? 'translate-x-[18px]' : 'translate-x-[3px]'
                }`}
              />
            </button>
          </label>
        </div>
      )}

      {/* Pool list */}
      <div
        className="animate-slide-up"
        style={{ animationDelay: '150ms', animationFillMode: 'both' }}
      >
        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <PoolRowSkeleton key={i} />
            ))}
          </div>
        ) : error ? (
          <Card className="text-center py-12">
            <p className="text-m-accent-danger text-sm font-mono mb-4">{error}</p>
            <Button variant="secondary" size="sm" onClick={refresh}>
              Retry
            </Button>
          </Card>
        ) : groups.length > 0 ? (
          <div className="space-y-3">
            {groups.map((group) => (
              <PoolGroupSection key={group.key} group={group} />
            ))}
          </div>
        ) : (
          /* No pools at all */
          <Card className="flex flex-col items-center py-16">
            <div className="w-16 h-16 rounded-full bg-white/[0.05] border border-white/[0.08] flex items-center justify-center mb-6">
              <svg className="w-7 h-7 text-m-text-tertiary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125" />
              </svg>
            </div>
            <h2 className="text-m-text-primary font-heading font-semibold text-lg mb-2">
              {hideEmpty ? 'No non-empty pools' : 'No pools yet'}
            </h2>
            <p className="text-m-text-secondary text-sm mb-6 max-w-sm text-center">
              {hideEmpty && pools.length > 0
                ? 'All pools are currently empty. Toggle "Hide empty" to see them.'
                : 'Be the first to create a liquidity pool on MnM AMM.'}
            </p>
            {hideEmpty && pools.length > 0 ? (
              <Button variant="secondary" onClick={toggleHideEmpty}>
                Show Empty Pools
              </Button>
            ) : (
              <Button onClick={() => setModalOpen(true)}>
                Create First Pool
              </Button>
            )}
          </Card>
        )}
      </div>

      {/* Create Pool Modal */}
      <CreatePoolModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSuccess={(poolAddress) => {
          setModalOpen(false);
          refresh();
        }}
      />
    </div>
  );
}
