'use client';

import { useState, useEffect } from 'react';
import { useConnection } from '@solana/wallet-adapter-react';
import { useWallet } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import { BN } from '@coral-xyz/anchor';
import type { PoolState } from '@sdk/types';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { formatPriceNumber } from '@/lib/format';
import { formatBinStep } from '@/lib/pool-registry';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
  shiftModeDescription,
} from '@/lib/shift-mode';
import { useMnm } from '@/hooks/useMnm';

interface StatsCardsProps {
  pool: PoolState;
  poolAddress: PublicKey;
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

export function StatsCards({ pool, poolAddress, activeBinPrice }: StatsCardsProps) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const client = useMnm();
  const [currentSlot, setCurrentSlot] = useState<number | null>(null);
  const [enablingShift, setEnablingShift] = useState(false);
  const [shiftError, setShiftError] = useState<string | null>(null);
  const [shiftSuccess, setShiftSuccess] = useState(false);

  const isAuthority = publicKey && pool.authority.equals(publicKey);
  const isStatic = pool.shiftEnabled === 0;

  const handleEnableShift = async () => {
    if (!isAuthority) return;
    setEnablingShift(true);
    setShiftError(null);
    try {
      await client.configureShift(
        poolAddress,
        1,    // shiftEnabled = ON
        3,    // shiftDefaultMode = Both directions
        1,    // maxShiftBins
        new BN(0), // no cooldown
      );
      setShiftSuccess(true);
    } catch (err: any) {
      setShiftError(err.message || 'Failed to enable auto-shift');
    } finally {
      setEnablingShift(false);
    }
  };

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
          {shiftSuccess ? (
            <>
              <Badge variant="success">↔ Both</Badge>
              <span className="text-xs text-emerald-400">Auto-shift enabled!</span>
            </>
          ) : (
            <>
              <Badge variant={shiftModeBadgeVariant(pool.shiftDefaultMode)}>
                {shiftModeLabel(pool.shiftDefaultMode)}
              </Badge>
              <span className="text-xs text-m-text-secondary">
                {shiftModeDescription(pool.shiftDefaultMode)}
              </span>
            </>
          )}
        </div>
        <p className="text-[10px] text-m-text-tertiary mt-1">
          Pool capability — each position chooses its own shift mode
        </p>
        {/* Admin-only: enable shift capability on pool */}
        {isStatic && isAuthority && !shiftSuccess && (
          <div className="mt-2 pt-2 border-t border-white/[0.06]">
            <p className="text-[10px] text-m-text-tertiary mb-1.5">Pool admin</p>
            <Button
              size="sm"
              variant="secondary"
              onClick={handleEnableShift}
              disabled={enablingShift}
            >
              {enablingShift ? 'Enabling...' : 'Enable Shift Capability'}
            </Button>
            {shiftError && (
              <p className="text-xs text-m-accent-danger mt-1">{shiftError}</p>
            )}
          </div>
        )}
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
