/**
 * @velocity-amm/sdk — TypeScript SDK for the Velocity Dynamic Bin Shifting AMM
 *
 * Provides a high-level client for interacting with the Velocity AMM program
 * on Solana, including pool creation, liquidity management, swaps, fee claims,
 * and the dynamic bin shifting engine.
 *
 * @example
 * ```ts
 * import { VelocityClient } from "@velocity-amm/sdk";
 * import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
 * import { Connection, Keypair } from "@solana/web3.js";
 *
 * const connection = new Connection("http://localhost:8899");
 * const wallet = new Wallet(Keypair.generate());
 * const provider = new AnchorProvider(connection, wallet, {});
 *
 * const client = new VelocityClient(provider);
 * const pool = await client.createPool(mintX, mintY, 10, 0, 30, 20);
 * ```
 *
 * @packageDocumentation
 */

// Client
export { VelocityClient } from "./client";
export type { TxOptions } from "./client";

// Types
export type {
  PoolState,
  Bin,
  BinArray,
  TickMap,
  Position,
  LiquidityParam,
  SwapResult,
} from "./types";
export { ShiftMode } from "./types";

// PDA derivation
export {
  getPoolAddress,
  getTickMapAddress,
  getVaultAddress,
  getBinArrayAddress,
  getPositionAddress,
  binIdToBinArrayIndex,
  binIdToInnerIndex,
} from "./pda";

// Math utilities
export {
  Q64_ONE,
  q64Mul,
  q64Div,
  getPriceFromBinId,
  computeSwapAmount,
  computeFee,
  updateFeeGrowth,
  computeFeesOwed,
  priceToDecimal,
  decimalToPrice,
} from "./math";

// Constants
export {
  PROGRAM_ID,
  BINS_PER_ARRAY,
  MAX_BINS_PER_POSITION,
  MAX_BIN_CROSSINGS,
  TICK_MAP_SIZE,
  TICK_MAP_BITS,
  DISCRIMINATOR_LEN,
  POOL_STATE_SIZE,
  BIN_ARRAY_SIZE,
  TICK_MAP_ACCOUNT_SIZE,
  POSITION_SIZE,
  BIN_SIZE,
} from "./constants";

// IDL (for advanced users who need direct Program access)
export { VELOCITY_IDL } from "./idl";
