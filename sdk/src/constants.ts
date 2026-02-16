import { PublicKey } from "@solana/web3.js";

/** MnM AMM on-chain program ID. */
/** Devnet program ID — used for local testing with bankrun. */
export const DEVNET_PROGRAM_ID = new PublicKey(
  "AZT6LbAaaGMZsr7WXVGey5NuNskZzqjuzp66S5fFfdMo"
);

/** Mainnet program ID. */
export const PROGRAM_ID = new PublicKey(
  "MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5"
);

/** Number of bins stored in each BinArray account. */
export const BINS_PER_ARRAY = 64;

/** Maximum number of bins a single Position can span. */
export const MAX_BINS_PER_POSITION = 64;

/** Maximum number of bin crossings allowed in a single swap. */
export const MAX_BIN_CROSSINGS = 4;

/** Number of u64 words in the TickMap bitmap (14 * 64 = 896 bits). */
export const TICK_MAP_SIZE = 14;

/** Total bits in the TickMap bitmap. */
export const TICK_MAP_BITS = TICK_MAP_SIZE * 64; // 896

/** Anchor account discriminator length in bytes. */
export const DISCRIMINATOR_LEN = 8;

/** On-chain PoolState struct size (excluding discriminator). */
export const POOL_STATE_SIZE = 376;

/** On-chain BinArray struct size (excluding discriminator). */
export const BIN_ARRAY_SIZE = 4200;

/** On-chain TickMap struct size (excluding discriminator). */
export const TICK_MAP_ACCOUNT_SIZE = 216;

/** On-chain Position struct size (excluding discriminator). */
export const POSITION_SIZE = 2656;

/** Single Bin struct size in bytes. */
export const BIN_SIZE = 64;
