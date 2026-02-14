'use client';

import Link from 'next/link';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import type { PoolState } from '@sdk/types';
import { Badge } from '@/components/ui/Badge';
import { formatAddress, formatPriceNumber, getTokenSymbol } from '@/lib/format';
import { formatBinStep } from '@/lib/pool-registry';
import {
  shiftModeLabel,
  shiftModeBadgeVariant,
} from '@/lib/shift-mode';
import { TokenLogo, TOKEN_COLORS, DEFAULT_GRADIENT } from '@/components/ui/TokenLogo';
import { Button } from '@/components/ui/Button';

interface PoolHeaderProps {
  pool: PoolState;
  address: string;
  activeBinPrice: number;
  priceChange24h?: number;
  volume24h?: number;
}

export function PoolHeader({
  pool,
  address,
  activeBinPrice,
  priceChange24h,
  volume24h,
}: PoolHeaderProps) {
  const { connected } = useWallet();
  const { setVisible } = useWalletModal();
  
  const mintX = pool.tokenMintX.toBase58();
  const mintY = pool.tokenMintY.toBase58();
  const symbolX = getTokenSymbol(mintX);
  const symbolY = getTokenSymbol(mintY);

  const upperX = symbolX.toUpperCase();
  const upperY = symbolY.toUpperCase();
  const [cX1] = TOKEN_COLORS[upperX] || DEFAULT_GRADIENT;
  const [cY1] = TOKEN_COLORS[upperY] || DEFAULT_GRADIENT;

  const handleManagePositions = () => {
    if (!connected) {
      setVisible(true);
      return;
    }
    // If connected, navigate to position management
    window.location.href = `/pool/${address}/position`;
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 sm:gap-4">
        {/* Overlapping token logos with glow */}
        <div className="relative flex items-center">
          <div
            className="absolute blur-2xl opacity-25 rounded-full"
            style={{
              background: `linear-gradient(135deg, ${cX1}, ${cY1})`,
              width: 60,
              height: 40,
              top: -2,
              left: -8,
            }}
          />
          <div className="relative z-10">
            <TokenLogo mint={mintX} symbol={symbolX} size="lg" />
          </div>
          <div className="relative z-20 -ml-3">
            <TokenLogo mint={mintY} symbol={symbolY} size="lg" />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl md:text-2xl font-heading font-bold tracking-tight text-m-text-primary">
            {symbolX} / {symbolY}
          </h1>
          <p className="text-xs md:text-sm text-m-text-tertiary mt-0.5 font-mono tracking-wide hidden sm:block">
            {formatAddress(address)}
          </p>
        </div>
        <div className="hidden sm:block">
          <Button size="sm" variant="primary" onClick={handleManagePositions}>
            {connected ? 'Manage Positions' : 'Connect Wallet'}
          </Button>
        </div>
      </div>
      
      {/* Badges - wrap on mobile */}
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{formatBinStep(pool.binStep)}</Badge>
        <Badge variant={shiftModeBadgeVariant(pool.shiftDefaultMode)}>
          {shiftModeLabel(pool.shiftDefaultMode)}
        </Badge>
        {pool.isPaused && <Badge variant="error">Paused</Badge>}
        {/* Mobile button */}
        <div className="sm:hidden ml-auto">
          <Button size="sm" variant="primary" onClick={handleManagePositions}>
            {connected ? 'Manage' : 'Connect'}
          </Button>
        </div>
      </div>

      
      {/* Price stats - mobile friendly layout */}
      <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
        <div className="text-left">
          <div className="text-xs text-m-text-tertiary uppercase tracking-wider">Active Price</div>
          <div className="text-lg md:text-xl font-mono font-semibold tabular-nums gradient-text stat-value">
            {formatPriceNumber(activeBinPrice)}
          </div>
        </div>
        {priceChange24h !== undefined && (
          <div className="text-right">
            <div className="text-xs text-m-text-tertiary uppercase tracking-wider">24h Change</div>
            <div
              className={`text-base md:text-lg font-mono font-semibold tabular-nums ${
                priceChange24h >= 0 ? 'text-m-accent-hot' : 'text-m-accent-danger'
              }`}
            >
              {priceChange24h >= 0 ? '+' : ''}
              {priceChange24h.toFixed(2)}%
            </div>
          </div>
        )}
        {volume24h !== undefined && (
          <div className="text-right hidden md:block">
            <div className="text-xs text-m-text-tertiary uppercase tracking-wider">Volume</div>
            <div className="text-lg font-mono font-semibold tabular-nums text-m-text-primary">
              ${volume24h.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
