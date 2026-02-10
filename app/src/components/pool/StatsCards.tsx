'use client';

import type { PoolState } from '@sdk/types';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { formatPriceNumber } from '@/lib/format';
import { formatBinStep } from '@/lib/pool-registry';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
  shiftModeDescription,
} from '@/lib/shift-mode';

interface StatsCardsProps {
  pool: PoolState;
  activeBinPrice: number;
}

function StatItem({
  label,
  children,
  icon,
}: {
  label: string;
  children: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="px-4 py-3">
      <div className="flex items-center justify-between">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-1">{label}</div>
        {icon && <div className="text-m-text-tertiary">{icon}</div>}
      </div>
      <div className="text-base font-mono font-semibold tabular-nums text-m-text-primary stat-value">
        {children}
      </div>
    </div>
  );
}

export function StatsCards({ pool, activeBinPrice }: StatsCardsProps) {
  return (
    <Card variant="glass" className="p-0 divide-y divide-white/[0.06]">
      <div className="px-4 py-3 bg-white/[0.02]">
        <h3 className="text-xs font-heading font-semibold text-m-text-tertiary uppercase tracking-widest">
          Pool Stats
        </h3>
      </div>
      <StatItem label="Active Price" icon={<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M1.5 12.5h11M3.5 8.5v4M7 4.5v8M10.5 1.5v11"/></svg>}>
        {formatPriceNumber(activeBinPrice)}
      </StatItem>
      <StatItem label="Active Bin" icon={<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><rect x="2" y="2" width="10" height="10" rx="1.5"/><path d="M5 7h4"/></svg>}>
        #{pool.activeBinId}
      </StatItem>
      <StatItem label="Bin Step" icon={<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2 12l4-4 2 2 4-6"/></svg>}>
        {formatBinStep(pool.binStep)}
      </StatItem>
      <StatItem label="Fee Tier" icon={<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="5" cy="5" r="2"/><circle cx="9" cy="9" r="2"/><path d="M11 3L3 11"/></svg>}>
        {(pool.lpFeeBps / 100).toFixed(2)}%
      </StatItem>
      <StatItem label="Protocol Fee" icon={<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M7 1v12M4 4l6 6M10 4L4 10"/></svg>}>
        {(pool.protocolFeeBps / 100).toFixed(2)}%
      </StatItem>
      <div className="px-4 py-3">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-1">Shift Mode</div>
        <div className="flex items-center gap-2">
          <Badge variant={shiftModeBadgeVariant(pool.shiftDefaultMode)}>
            {shiftModeLabel(pool.shiftDefaultMode)}
          </Badge>
          <span className="text-xs text-m-text-secondary">
            {shiftModeDescription(pool.shiftDefaultMode)}
          </span>
        </div>
      </div>
    </Card>
  );
}
