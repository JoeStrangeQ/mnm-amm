'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useAllPools } from '@/hooks/useAllPools';
import type { PoolEntry } from '@/hooks/useAllPools';
import { formatAddress, formatBN, formatPriceNumber, formatTvl, formatTokenAmount, getTokenSymbol } from '@/lib/format';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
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

  const symbolX = getTokenSymbol(pool.tokenMintX.toBase58());
  const symbolY = getTokenSymbol(pool.tokenMintY.toBase58());
  const priceQ64 = getPriceFromBinId(pool.activeBinId, pool.binStep);
  const price = priceToDecimal(priceQ64);
  const tier = getFeeTierByBinStep(pool.binStep);

  const upperX = symbolX.toUpperCase();
  const upperY = symbolY.toUpperCase();
  const [cX1] = TOKEN_COLORS[upperX] || DEFAULT_GRADIENT;
  const [cY1] = TOKEN_COLORS[upperY] || DEFAULT_GRADIENT;

  // Liquidity depth ratio (X vs Y)
  const liqX = pool.totalLiquidityX.toNumber();
  const liqY = pool.totalLiquidityY.toNumber();
  const total = liqX + liqY;
  const ratioX = total > 0 ? (liqX / total) * 100 : 50;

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
                {/* Mini liquidity depth bar */}
                {total > 0 && (
                  <div className="hidden sm:flex items-center gap-1.5">
                    <span className="text-[10px] text-m-text-tertiary">{symbolX}</span>
                    <div className="w-20 h-1 rounded-full overflow-hidden bg-white/[0.04]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${ratioX}%`,
                          background: `linear-gradient(90deg, ${cX1}, ${cY1})`,
                        }}
                      />
                    </div>
                    <span className="text-[10px] text-m-text-tertiary">{symbolY}</span>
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
/*  Page                                                              */
/* ------------------------------------------------------------------ */

export default function PoolExplorer() {
  const { pools, loading, error, refresh } = useAllPools();
  const [modalOpen, setModalOpen] = useState(false);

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
          Browse active MnM AMM pools on Devnet
        </p>
      </div>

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
        ) : pools.length > 0 ? (
          <div className="space-y-3">
            {pools.map((entry) => (
              <PoolRow key={entry.address.toBase58()} entry={entry} />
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
              No pools yet
            </h2>
            <p className="text-m-text-secondary text-sm mb-6 max-w-sm text-center">
              Be the first to create a liquidity pool on MnM AMM.
            </p>
            <Button onClick={() => setModalOpen(true)}>
              Create First Pool
            </Button>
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
