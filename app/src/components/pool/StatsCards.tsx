'use client';

import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { BN } from '@coral-xyz/anchor';
import type { PoolState } from '@sdk/types';
import { useMnm } from '@/hooks/useMnm';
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
  poolAddress: PublicKey;
  activeBinPrice: number;
  onRefresh?: () => void;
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
    <div className="px-3 md:px-4 py-3">
      <div className="flex items-center justify-between">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-1">{label}</div>
        {icon && <div className="text-m-text-tertiary">{icon}</div>}
      </div>
      <div className="text-sm md:text-base font-mono font-semibold tabular-nums text-m-text-primary stat-value break-all">
        {children}
      </div>
    </div>
  );
}

export function StatsCards({ pool, poolAddress, activeBinPrice, onRefresh }: StatsCardsProps) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const client = useMnm();
  const [currentSlot, setCurrentSlot] = useState<number | null>(null);
  const [shiftLoading, setShiftLoading] = useState(false);
  const [shiftError, setShiftError] = useState('');

  const isAuthority = publicKey && pool.authority.equals(publicKey);

  const handleEnableShift = useCallback(async () => {
    if (!isAuthority) return;
    setShiftLoading(true);
    setShiftError('');
    try {
      await client.configureShift(poolAddress, 1, 3, 1, new BN(0));
      onRefresh?.();
    } catch (err: any) {
      setShiftError(err.message?.slice(0, 100) || 'Failed');
    } finally {
      setShiftLoading(false);
    }
  }, [client, poolAddress, isAuthority, onRefresh]);

  const cooldownSlots = pool.shiftCooldownSlots.toNumber();
  const lastShiftSlot = pool.lastShiftSlot.toNumber();
  const hasCooldown = cooldownSlots > 0;

  // Fetch current slot only when cooldown is configured
  useEffect(() => {
    if (!hasCooldown) return;
    let cancelled = false;
    const fetch = async () => {
      try {
        const slot = await connection.getSlot();
        if (!cancelled) setCurrentSlot(slot);
      } catch {}
    };
    fetch();
    const id = setInterval(fetch, 5000);
    return () => { cancelled = true; clearInterval(id); };
  }, [connection, hasCooldown]);

  const cooldownExpiresAt = lastShiftSlot + cooldownSlots;
  const cooldownActive = hasCooldown && currentSlot !== null && currentSlot < cooldownExpiresAt;
  const slotsRemaining = cooldownActive ? cooldownExpiresAt - currentSlot! : 0;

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
        <p className="text-[10px] text-m-text-tertiary mt-1">
          Pool capability — each position chooses its own shift mode
        </p>
        {isAuthority && pool.shiftEnabled === 0 && (
          <button
            onClick={handleEnableShift}
            disabled={shiftLoading}
            className="mt-2 w-full rounded-lg bg-m-accent/10 hover:bg-m-accent/20 text-m-accent text-xs font-medium py-1.5 px-3 transition-all disabled:opacity-40"
          >
            {shiftLoading ? 'Enabling...' : 'Enable Auto-Shift'}
          </button>
        )}
        {shiftError && <p className="text-[10px] text-red-400 mt-1">{shiftError}</p>}
      </div>
      {/* Cooldown status */}
      <div className="px-4 py-3">
        <div className="text-xs text-m-text-tertiary uppercase tracking-wider mb-1">Shift Cooldown</div>
        {!hasCooldown ? (
          <div className="flex items-center gap-2">
            <span className="text-xs text-m-text-secondary">Disabled</span>
          </div>
        ) : cooldownActive ? (
          <div className="flex items-center gap-2">
            <Badge variant="warning">Active</Badge>
            <span className="text-xs text-m-text-secondary font-mono">
              {slotsRemaining.toLocaleString()} slots remaining
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Badge variant="success">Ready</Badge>
            <span className="text-xs text-m-text-secondary font-mono">
              {cooldownSlots.toLocaleString()} slot window
            </span>
          </div>
        )}
        {hasCooldown && lastShiftSlot > 0 && (
          <div className="text-[10px] text-m-text-tertiary mt-1 font-mono">
            Last shift: slot {lastShiftSlot.toLocaleString()}
          </div>
        )}
      </div>
    </Card>
  );
}
