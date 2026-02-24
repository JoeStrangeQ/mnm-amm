import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";

/**
 * Shift mode for a position's liquidity.
 * Controls whether liquidity automatically follows the price during bin crossings.
 */
export enum ShiftMode {
  /** Liquidity stays in place (default). */
  Static = 0,
  /** Liquidity shifts right (follows price increases, X->Y swaps). */
  Right = 1,
  /** Liquidity shifts left (follows price decreases, Y->X swaps). */
  Left = 2,
  /** Liquidity shifts in both directions. */
  Both = 3,
}

/**
 * On-chain PoolState account data (376 bytes, zero-copy repr(C)).
 *
 * The pool is the central account for a MnM AMM trading pair.
 * It tracks both token mints, vault addresses, the active bin, fee
 * parameters, and global liquidity/fee accumulators.
 */
export interface PoolState {
  /** Pool creator / admin public key. */
  authority: PublicKey;
  /** Token X mint address. */
  tokenMintX: PublicKey;
  /** Token Y mint address. */
  tokenMintY: PublicKey;
  /** Token program for mint X (SPL Token or Token-2022). */
  tokenProgramX: PublicKey;
  /** Token program for mint Y (SPL Token or Token-2022). */
  tokenProgramY: PublicKey;
  /** Token X vault PDA address. */
  tokenVaultX: PublicKey;
  /** Token Y vault PDA address. */
  tokenVaultY: PublicKey;
  /** Current active bin ID (determines the price). Signed 32-bit integer. */
  activeBinId: number;
  /** Basis points between adjacent bin prices (e.g. 10 = 0.10%). */
  binStep: number;
  /** Protocol fee in basis points. */
  protocolFeeBps: number;
  /** LP fee in basis points. */
  lpFeeBps: number;
  /** Total token X liquidity across all bins. */
  totalLiquidityX: BN;
  /** Total token Y liquidity across all bins. */
  totalLiquidityY: BN;
  /** Global fee growth accumulator for token X (Q64.64 fixed-point). */
  feeGrowthGlobalX: BN;
  /** Global fee growth accumulator for token Y (Q64.64 fixed-point). */
  feeGrowthGlobalY: BN;
  /** Accumulated protocol fees for token X. */
  protocolFeesX: BN;
  /** Accumulated protocol fees for token Y. */
  protocolFeesY: BN;
  /** Emergency pause flag: 0 = active, 1 = paused. */
  isPaused: boolean;
  /** PDA bump seed. */
  bump: number;
  /** Whether on-chain bin shifting is enabled (0=disabled, 1=enabled). */
  shiftEnabled: number;
  /** Default shift mode for new positions. */
  shiftDefaultMode: number;
  /** Maximum bins shifted per bin crossing during swap. */
  maxShiftBins: number;
  /** Minimum slots between shift operations (0=no cooldown). */
  shiftCooldownSlots: BN;
  /** Slot number of the last shift operation. */
  lastShiftSlot: BN;
}

/**
 * A single bin storing liquidity and per-unit fee accumulators (64 bytes).
 *
 * Each bin represents a discrete price point in the AMM. Liquidity deposited
 * into a bin earns fees proportional to swap volume that crosses through it.
 */
export interface Bin {
  /** Token X liquidity deposited in this bin. */
  liquidityX: BN;
  /** Token Y liquidity deposited in this bin. */
  liquidityY: BN;
  /** Fee growth per unit liquidity for token X (Q64.64). */
  feeGrowthX: BN;
  /** Fee growth per unit liquidity for token Y (Q64.64). */
  feeGrowthY: BN;
  /** Token X liquidity that shifts with price (subset of liquidityX). */
  shiftLiquidityX: BN;
  /** Token Y liquidity that shifts with price (subset of liquidityY). */
  shiftLiquidityY: BN;
  /** Total LP shares outstanding in this bin (for multi-LP support). */
  totalShares: BN;
}

/**
 * On-chain BinArray account data (4200 bytes, zero-copy repr(C)).
 *
 * Stores a contiguous range of 64 bins. A bin at global bin_id maps to:
 *   arrayIndex = Math.floor(bin_id / 64)  (using Euclidean division for negatives)
 *   innerIndex = bin_id mod 64  (Euclidean remainder)
 */
export interface BinArray {
  /** The pool this bin array belongs to. */
  pool: PublicKey;
  /** Array index (bin_id div_euclid 64). Signed 32-bit integer. */
  index: number;
  /** PDA bump seed. */
  bump: number;
  /** The 64 bins stored in this array. */
  bins: Bin[];
  /** Bitmap of active bins (1 bit per bin, bit i = bins[i]). H-03 fix. */
  activeBins: BN;
}

/**
 * On-chain TickMap account data (216 bytes, zero-copy repr(C)).
 *
 * Provides O(1) lookup of active bins using a 896-bit bitmap.
 * Each bit represents one bin; hardware intrinsics (leading_zeros /
 * trailing_zeros) enable constant-time next-active-bin traversal during swaps.
 */
export interface TickMap {
  /** The pool this tick map belongs to. */
  pool: PublicKey;
  /** Bitmap for active bin tracking: 14 x u64 words = 896 bits. */
  bitmap: BN[];
  /** PDA bump seed. */
  bump: number;
}

/**
 * On-chain Position account data (704 bytes, zero-copy repr(C)).
 *
 * Represents an LP's concentrated liquidity across a contiguous range of bins.
 * Tracks per-bin shares and fee growth checkpoints for fee accrual.
 */
export interface Position {
  /** Position owner's public key. */
  owner: PublicKey;
  /** Pool this position belongs to. */
  pool: PublicKey;
  /** Lower bound bin ID (inclusive). Signed 32-bit integer. */
  lowerBinId: number;
  /** Upper bound bin ID (inclusive). Signed 32-bit integer. */
  upperBinId: number;
  /** Token X liquidity deposited per bin (index 0 = lowerBinId, etc.). Length 64. */
  liquidityX: BN[];
  /** Token Y liquidity deposited per bin (index 0 = lowerBinId, etc.). Length 64. */
  liquidityY: BN[];
  /** Per-bin fee growth X checkpoints (Q64.64). Length 64. H-05 fix. */
  feeCheckpointX: BN[];
  /** Per-bin fee growth Y checkpoints (Q64.64). Length 64. H-05 fix. */
  feeCheckpointY: BN[];
  /** Unclaimed fees owed in token X. */
  feesOwedX: BN;
  /** Unclaimed fees owed in token Y. */
  feesOwedY: BN;
  /** PDA bump seed. */
  bump: number;
  /** Shift mode: 0=static, 1=right, 2=left, 3=both. */
  shiftMode: number;
  /** Proportional shares per bin (for crank_shift). Length 64. Zero for legacy positions. */
  sharesPerBin: BN[];
  /** Original deposit distribution weights in basis points. Sum = 10000. Length 64. */
  distributionWeights: number[];
  /** Center bin ID — anchor for drift calculation. */
  centerBinId: number;
}

/**
 * Parameters for depositing liquidity into a single bin.
 * Used as an element of the Vec<LiquidityParam> argument to add_liquidity.
 */
export interface LiquidityParam {
  /** Target bin ID for this liquidity deposit. Signed 32-bit integer. */
  binId: number;
  /** Amount of token X to deposit into this bin. */
  amountX: BN;
  /** Amount of token Y to deposit into this bin. */
  amountY: BN;
}

/**
 * Result of a swap amount computation (client-side preview).
 */
export interface SwapResult {
  /** Amount of output token the user receives. */
  amountOut: BN;
  /** Amount of input token actually consumed from the user. */
  amountConsumed: BN;
}
