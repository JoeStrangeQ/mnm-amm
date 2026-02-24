'use client';

import { PublicKey } from '@solana/web3.js';
import type { Position, PoolState, BinArray } from '@sdk/types';
import { PositionCard } from './PositionCard';

interface PositionListProps {
  positions: Array<{ address: PublicKey; account: Position }>;
  pool: PoolState;
  poolAddress: PublicKey;
  binArray?: BinArray | null;
  onRefresh: () => void;
  onRemove: (position: Position, address: PublicKey) => void;
  /** Whether the connected wallet owns these positions */
  isOwner?: boolean;
}

export function PositionList({
  positions,
  pool,
  poolAddress,
  binArray,
  onRefresh,
  onRemove,
  isOwner = true,
}: PositionListProps) {
  if (positions.length === 0) {
    return (
      <div className="text-center py-12 text-m-text-tertiary">
        <p className="text-lg mb-2">No positions found</p>
        <p className="text-sm">Add liquidity below to create a position</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {positions
        .slice()
        .sort((a, b) => (b.account.shiftMode !== 0 ? 1 : 0) - (a.account.shiftMode !== 0 ? 1 : 0))
        .map((p) => (
        <PositionCard
          key={p.address.toBase58()}
          position={p.account}
          address={p.address}
          pool={pool}
          poolAddress={poolAddress}
          binArray={binArray}
          onRefresh={onRefresh}
          onRemove={() => onRemove(p.account, p.address)}
          isOwner={isOwner}
        />
      ))}
    </div>
  
  );
}
