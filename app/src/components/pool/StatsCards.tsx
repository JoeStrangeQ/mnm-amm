'use client';

import type { PoolState } from '@sdk/types';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { formatPriceNumber } from '@/lib/format';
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
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="px-4 py-3">
      <div className="text-xs text-v-text-tertiary uppercase tracking-wider mb-1">{label}</div>
      <div className="text-base font-mono font-semibold tabular-nums text-v-text-primary">
        {children}
      </div>
    </div>
  );
}

export function StatsCards({ pool, activeBinPrice }: StatsCardsProps) {
  return (
    <Card className="p-0 divide-y divide-v-border">
      <div className="px-4 py-3">
        <h3 className="text-sm font-heading font-semibold text-v-text-secondary uppercase tracking-wider">
          Pool Stats
        </h3>
      </div>
      <StatItem label="Active Price">
        {formatPriceNumber(activeBinPrice)}
      </StatItem>
      <StatItem label="Active Bin">
        #{pool.activeBinId}
      </StatItem>
      <StatItem label="Bin Step">
        {pool.binStep} bps
      </StatItem>
      <StatItem label="Fee Tier">
        {(pool.lpFeeBps / 100).toFixed(2)}%
      </StatItem>
      <StatItem label="Protocol Fee">
        {(pool.protocolFeeBps / 100).toFixed(2)}%
      </StatItem>
      <div className="px-4 py-3">
        <div className="text-xs text-v-text-tertiary uppercase tracking-wider mb-1">Shift Mode</div>
        <div className="flex items-center gap-2">
          <Badge variant={shiftModeBadgeVariant(pool.shiftDefaultMode)}>
            {shiftModeLabel(pool.shiftDefaultMode)}
          </Badge>
          <span className="text-xs text-v-text-secondary">
            {shiftModeDescription(pool.shiftDefaultMode)}
          </span>
        </div>
      </div>
    </Card>
  );
}
