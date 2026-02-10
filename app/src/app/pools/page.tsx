'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import { useAllPools } from '@/hooks/useAllPools';
import type { PoolEntry } from '@/hooks/useAllPools';
import { formatAddress, formatBN, formatPriceNumber, getTokenSymbol } from '@/lib/format';
import { getPriceFromBinId, priceToDecimal } from '@sdk/math';
import { FEE_TIERS, getFeeTierByBinStep, formatBinStep } from '@/lib/pool-registry';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
} from '@/lib/shift-mode';
import { CreatePoolModal } from '@/components/pool/CreatePoolModal';
import { TokenLogo } from '@/components/ui/TokenLogo';

/* ------------------------------------------------------------------ */
/*  Filter tabs                                                       */
/* ------------------------------------------------------------------ */

const FILTER_OPTIONS = [
  { label: 'All', binStep: null },
  ...FEE_TIERS.map((t) => ({ label: t.label, binStep: t.binStep })),
];

/* ------------------------------------------------------------------ */
/*  Shimmer skeleton                                                  */
/* ------------------------------------------------------------------ */

function PoolRowSkeleton() {
  return (
    <div className="glow-card bg-m-surface border border-m-border rounded-xl p-5">
      <div className="flex items-center gap-4">
        <div className="flex -space-x-2">
          <div className="w-9 h-9 rounded-full bg-m-surface-raised border border-m-border animate-shimmer" />
          <div className="w-9 h-9 rounded-full bg-m-surface-raised border border-m-border animate-shimmer" />
        </div>
        <div className="flex-1">
          <div className="h-4 w-32 bg-m-surface-raised rounded animate-shimmer mb-2" />
          <div className="h-3 w-24 bg-m-surface-raised rounded animate-shimmer" />
        </div>
        <div className="hidden sm:flex items-center gap-6">
          <div className="h-4 w-16 bg-m-surface-raised rounded animate-shimmer" />
          <div className="h-4 w-14 bg-m-surface-raised rounded animate-shimmer" />
          <div className="h-4 w-14 bg-m-surface-raised rounded animate-shimmer" />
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

  const symbolX = getTokenSymbol(pool.tokenMintX.toBase58(), 'Token X');
  const symbolY = getTokenSymbol(pool.tokenMintY.toBase58(), 'Token Y');
  const priceQ64 = getPriceFromBinId(pool.activeBinId, pool.binStep);
  const price = priceToDecimal(priceQ64);
  const tier = getFeeTierByBinStep(pool.binStep);

  return (
    <Link href={`/pool/${address}`}>
      <div className="glow-card bg-m-surface border border-m-border rounded-xl p-5 hover:border-m-accent/20 hover:shadow-md hover:shadow-m-accent/5 hover:-translate-y-0.5 transition-all duration-flow ease-flow">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex -space-x-2">
              <TokenLogo symbol={symbolX} size="md" />
              <TokenLogo symbol={symbolY} size="md" />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="text-m-text-primary font-heading font-semibold">
                  {symbolX} / {symbolY}
                </span>
                {pool.isPaused ? (
                  <Badge variant="warning">Paused</Badge>
                ) : (
                  <Badge variant="info">Active</Badge>
                )}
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
              <span className="text-xs font-mono text-m-text-tertiary">
                {formatAddress(address)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-6">
            <div className="text-right">
              <div className="text-xs text-m-text-tertiary mb-0.5">Price</div>
              <div className="text-sm font-mono tabular-nums text-m-text-primary">
                {formatPriceNumber(price)}
              </div>
            </div>
            <div className="text-right hidden sm:block">
              <div className="text-xs text-m-text-tertiary mb-0.5">Fee Tier</div>
              <div className="text-sm font-mono text-m-text-primary">{formatBinStep(pool.binStep)}</div>
            </div>
            <div className="text-right hidden md:block">
              <div className="text-xs text-m-text-tertiary mb-0.5">TVL</div>
              <div className="text-sm font-mono text-m-text-primary">
                {formatBN(pool.totalLiquidityX)} / {formatBN(pool.totalLiquidityY)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-m-text-tertiary mb-0.5">Shift</div>
              <Badge variant={shiftModeBadgeVariant(pool.shiftDefaultMode)} dot={pool.shiftEnabled === 1}>
                {shiftModeLabel(pool.shiftDefaultMode)}
              </Badge>
            </div>
            <div className="text-m-text-tertiary">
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
  const [filterBinStep, setFilterBinStep] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const filteredPools = useMemo(() => {
    if (filterBinStep === null) return pools;
    return pools.filter((p) => p.account.binStep === filterBinStep);
  }, [pools, filterBinStep]);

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

      {/* Filter row */}
      <div
        className="mb-6 animate-slide-up"
        style={{ animationDelay: '75ms', animationFillMode: 'both' }}
      >
        <div className="inline-flex rounded-full bg-m-surface-raised p-1 flex-wrap">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.label}
              onClick={() => setFilterBinStep(opt.binStep)}
              className={`inline-flex items-center justify-center px-4 py-1.5 rounded-full text-xs font-medium transition-all duration-200 ease-snap cursor-pointer
                ${
                  filterBinStep === opt.binStep
                    ? 'bg-m-accent text-m-void shadow-sm'
                    : 'text-m-text-secondary hover:text-m-text-primary'
                }
              `}
            >
              {opt.label}
            </button>
          ))}
        </div>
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
        ) : filteredPools.length > 0 ? (
          <div className="space-y-3">
            {filteredPools.map((entry) => (
              <PoolRow key={entry.address.toBase58()} entry={entry} />
            ))}
          </div>
        ) : pools.length > 0 && filteredPools.length === 0 ? (
          /* Pools exist but filter excludes all */
          <Card className="text-center py-12">
            <p className="text-m-text-secondary text-sm mb-2">
              No pools match the selected fee tier.
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilterBinStep(null)}
            >
              Clear filter
            </Button>
          </Card>
        ) : (
          /* No pools at all */
          <Card className="flex flex-col items-center py-16">
            <div className="w-16 h-16 rounded-full bg-m-surface-raised border border-m-border flex items-center justify-center mb-6">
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

      {/* Pool count */}
      {!loading && pools.length > 0 && (
        <div
          className="mt-4 text-center text-xs text-m-text-tertiary animate-slide-up"
          style={{ animationDelay: '300ms', animationFillMode: 'both' }}
        >
          Showing {filteredPools.length} of {pools.length} pool{pools.length !== 1 ? 's' : ''}
        </div>
      )}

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
