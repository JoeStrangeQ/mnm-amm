import { PublicKey } from "@solana/web3.js";
import { PROGRAM_ID } from "./constants";

/**
 * Encode a signed 32-bit integer as a 4-byte little-endian Buffer.
 * Handles negative values correctly via two's complement.
 */
function encodeI32(value: number): Buffer {
  const buf = Buffer.alloc(4);
  buf.writeInt32LE(value, 0);
  return buf;
}

/**
 * Encode an unsigned 16-bit integer as a 2-byte little-endian Buffer.
 */
function encodeU16(value: number): Buffer {
  const buf = Buffer.alloc(2);
  buf.writeUInt16LE(value, 0);
  return buf;
}

/**
 * Derive the Pool PDA address.
 *
 * Seeds: [b"pool", token_mint_x, token_mint_y, bin_step (u16 LE)]
 *
 * @param mintX - Token X mint public key
 * @param mintY - Token Y mint public key
 * @param binStep - Bin step in basis points (u16)
 * @param programId - Program ID (defaults to Velocity AMM program)
 * @returns Tuple of [pool address, bump seed]
 */
export function getPoolAddress(
  mintX: PublicKey,
  mintY: PublicKey,
  binStep: number,
  programId: PublicKey = PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [
      Buffer.from("pool"),
      mintX.toBuffer(),
      mintY.toBuffer(),
      encodeU16(binStep),
    ],
    programId
  );
}

/**
 * Derive the TickMap PDA address.
 *
 * Seeds: [b"tick_map", pool]
 *
 * @param pool - Pool public key
 * @param programId - Program ID (defaults to Velocity AMM program)
 * @returns Tuple of [tick map address, bump seed]
 */
export function getTickMapAddress(
  pool: PublicKey,
  programId: PublicKey = PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("tick_map"), pool.toBuffer()],
    programId
  );
}

/**
 * Derive a token vault PDA address.
 *
 * Seeds: [b"vault_x" | b"vault_y", pool]
 *
 * @param pool - Pool public key
 * @param isX - True for vault_x, false for vault_y
 * @param programId - Program ID (defaults to Velocity AMM program)
 * @returns Tuple of [vault address, bump seed]
 */
export function getVaultAddress(
  pool: PublicKey,
  isX: boolean,
  programId: PublicKey = PROGRAM_ID
): [PublicKey, number] {
  const seed = isX ? "vault_x" : "vault_y";
  return PublicKey.findProgramAddressSync(
    [Buffer.from(seed), pool.toBuffer()],
    programId
  );
}

/**
 * Derive a BinArray PDA address.
 *
 * Seeds: [b"bin_array", pool, index (i32 LE)]
 *
 * The index is a signed 32-bit integer computed as:
 *   index = Math.floor(binId / BINS_PER_ARRAY) using Euclidean division.
 *
 * @param pool - Pool public key
 * @param index - BinArray index (signed i32: binId div_euclid 64)
 * @param programId - Program ID (defaults to Velocity AMM program)
 * @returns Tuple of [bin array address, bump seed]
 */
export function getBinArrayAddress(
  pool: PublicKey,
  index: number,
  programId: PublicKey = PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("bin_array"), pool.toBuffer(), encodeI32(index)],
    programId
  );
}

/**
 * Derive a Position PDA address.
 *
 * Seeds: [b"position", pool, owner, lower_bin_id (i32 LE)]
 *
 * @param pool - Pool public key
 * @param owner - Position owner public key
 * @param lowerBinId - Lower bound bin ID (signed i32)
 * @param programId - Program ID (defaults to Velocity AMM program)
 * @returns Tuple of [position address, bump seed]
 */
export function getPositionAddress(
  pool: PublicKey,
  owner: PublicKey,
  lowerBinId: number,
  programId: PublicKey = PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [
      Buffer.from("position"),
      pool.toBuffer(),
      owner.toBuffer(),
      encodeI32(lowerBinId),
    ],
    programId
  );
}

/**
 * Compute the BinArray index for a given global bin ID.
 *
 * Uses Euclidean division (floor division that rounds toward negative infinity)
 * so that negative bin IDs map correctly.
 *
 * @param binId - Global bin ID (signed i32)
 * @returns BinArray index (signed i32)
 */
export function binIdToBinArrayIndex(binId: number): number {
  // Euclidean division: floor(binId / 64) for positive,
  // rounds toward -infinity for negative.
  return Math.floor(binId / 64);
}

/**
 * Compute the inner index within a BinArray for a given global bin ID.
 *
 * Uses Euclidean remainder so the result is always in [0, 63].
 *
 * @param binId - Global bin ID (signed i32)
 * @returns Inner index within the BinArray [0, 63]
 */
export function binIdToInnerIndex(binId: number): number {
  return ((binId % 64) + 64) % 64;
}
