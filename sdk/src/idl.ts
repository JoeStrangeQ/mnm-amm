/**
 * Minimal inline IDL for the Velocity AMM program (Anchor 0.30.x format).
 *
 * Since `anchor build --no-idl` is used (IDL gen broken due to proc-macro2
 * compat), we define the IDL manually in TypeScript. Discriminators are
 * computed at module load time using SHA-256, matching Anchor's convention:
 *   - Instruction: first 8 bytes of sha256("global:<snake_case_name>")
 *   - Account: first 8 bytes of sha256("account:<PascalCaseName>")
 *
 * The IDL uses the new Anchor 0.30.x format with `address`, `metadata`,
 * `discriminator` arrays, `writable`/`signer` flags, and `pubkey` type.
 */
import { createHash } from "crypto";
import type { Idl } from "@coral-xyz/anchor";

/** Compute the 8-byte Anchor discriminator for a given namespace and name. */
function disc(prefix: string, name: string): number[] {
  const hash = createHash("sha256")
    .update(prefix + name)
    .digest();
  return Array.from(hash.slice(0, 8));
}

/** Instruction discriminator shorthand. */
function ixDisc(snakeCaseName: string): number[] {
  return disc("global:", snakeCaseName);
}

/** Account discriminator shorthand. */
function acctDisc(pascalCaseName: string): number[] {
  return disc("account:", pascalCaseName);
}

/** Event discriminator shorthand. */
function eventDisc(pascalCaseName: string): number[] {
  return disc("event:", pascalCaseName);
}

/**
 * Build the complete Velocity AMM IDL in the Anchor 0.30.x format.
 *
 * We use a function so discriminators are computed once at import time,
 * and the resulting object is structurally compatible with Anchor's Idl type.
 */
function buildIdl(): Idl {
  return {
    address: "AZT6LbAaaGMZsr7WXVGey5NuNskZzqjuzp66S5fFfdMo",
    metadata: {
      name: "velocity_amm",
      version: "0.1.0",
      spec: "0.1.0",
      description: "Velocity Dynamic Bin Shifting AMM",
    },
    instructions: [
      {
        name: "initialize_pool",
        discriminator: ixDisc("initialize_pool"),
        accounts: [
          { name: "pool", writable: true },
          { name: "token_mint_x" },
          { name: "token_mint_y" },
          { name: "authority", writable: true, signer: true },
          { name: "system_program", address: "11111111111111111111111111111111" },
        ],
        args: [
          { name: "bin_step", type: "u16" },
          { name: "active_bin_id", type: "i32" },
          { name: "protocol_fee_bps", type: "u16" },
          { name: "lp_fee_bps", type: "u16" },
        ],
      },
      {
        name: "initialize_tick_map",
        discriminator: ixDisc("initialize_tick_map"),
        accounts: [
          { name: "pool", writable: true },
          { name: "tick_map", writable: true },
          { name: "authority", writable: true, signer: true },
          { name: "system_program", address: "11111111111111111111111111111111" },
        ],
        args: [],
      },
      {
        name: "initialize_vaults",
        discriminator: ixDisc("initialize_vaults"),
        accounts: [
          { name: "pool", writable: true },
          { name: "token_mint_x" },
          { name: "token_mint_y" },
          { name: "token_vault_x", writable: true },
          { name: "token_vault_y", writable: true },
          { name: "authority", writable: true, signer: true },
          { name: "system_program", address: "11111111111111111111111111111111" },
          { name: "token_program", address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
          { name: "rent", address: "SysvarRent111111111111111111111111111111111" },
        ],
        args: [],
      },
      {
        name: "initialize_bin_array",
        discriminator: ixDisc("initialize_bin_array"),
        accounts: [
          { name: "pool", writable: true },
          { name: "bin_array", writable: true },
          { name: "authority", writable: true, signer: true },
          { name: "system_program", address: "11111111111111111111111111111111" },
        ],
        args: [
          { name: "index", type: "i32" },
        ],
      },
      {
        name: "initialize_position",
        discriminator: ixDisc("initialize_position"),
        accounts: [
          { name: "pool" },
          { name: "position", writable: true },
          { name: "owner", writable: true, signer: true },
          { name: "system_program", address: "11111111111111111111111111111111" },
        ],
        args: [
          { name: "lower_bin_id", type: "i32" },
        ],
      },
      {
        name: "add_liquidity",
        discriminator: ixDisc("add_liquidity"),
        accounts: [
          { name: "pool", writable: true },
          { name: "tick_map", writable: true },
          { name: "bin_array", writable: true },
          { name: "position", writable: true },
          { name: "token_vault_x", writable: true },
          { name: "token_vault_y", writable: true },
          { name: "user_token_x", writable: true },
          { name: "user_token_y", writable: true },
          { name: "owner", writable: true, signer: true },
          { name: "token_program", address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
        ],
        args: [
          {
            name: "liquidity_params",
            type: { vec: { defined: { name: "LiquidityParam" } } },
          },
        ],
      },
      {
        name: "swap",
        discriminator: ixDisc("swap"),
        accounts: [
          { name: "pool", writable: true },
          { name: "tick_map", writable: true },
          { name: "bin_array", writable: true },
          { name: "token_vault_x", writable: true },
          { name: "token_vault_y", writable: true },
          { name: "user_token_in", writable: true },
          { name: "user_token_out", writable: true },
          { name: "user", signer: true },
          { name: "token_program", address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
        ],
        args: [
          { name: "amount_in", type: "u64" },
          { name: "min_amount_out", type: "u64" },
          { name: "swap_x_to_y", type: "bool" },
        ],
      },
      {
        name: "remove_liquidity",
        discriminator: ixDisc("remove_liquidity"),
        accounts: [
          { name: "pool", writable: true },
          { name: "tick_map", writable: true },
          { name: "bin_array", writable: true },
          { name: "position", writable: true },
          { name: "token_vault_x", writable: true },
          { name: "token_vault_y", writable: true },
          { name: "user_token_x", writable: true },
          { name: "user_token_y", writable: true },
          { name: "owner", signer: true },
          { name: "token_program", address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
        ],
        args: [
          { name: "bin_ids", type: { vec: "i32" } },
          { name: "amounts", type: { vec: "u64" } },
        ],
      },
      {
        name: "claim_fees",
        discriminator: ixDisc("claim_fees"),
        accounts: [
          { name: "pool", writable: true },
          { name: "position", writable: true },
          { name: "bin_array" },
          { name: "token_vault_x", writable: true },
          { name: "token_vault_y", writable: true },
          { name: "user_token_x", writable: true },
          { name: "user_token_y", writable: true },
          { name: "owner", signer: true },
          { name: "token_program", address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
        ],
        args: [],
      },
      {
        name: "move_liquidity",
        discriminator: ixDisc("move_liquidity"),
        accounts: [
          { name: "pool", writable: true },
          { name: "tick_map", writable: true },
          { name: "bin_array", writable: true },
          { name: "position", writable: true },
          { name: "owner", signer: true },
        ],
        args: [
          { name: "source_bins", type: { vec: "i32" } },
          { name: "dest_bins", type: { vec: "i32" } },
          { name: "amounts", type: { vec: "u64" } },
        ],
      },
      {
        name: "close_position",
        discriminator: ixDisc("close_position"),
        accounts: [
          { name: "pool" },
          { name: "position", writable: true },
          { name: "owner", writable: true, signer: true },
        ],
        args: [],
      },
      {
        name: "set_shift_mode",
        discriminator: ixDisc("set_shift_mode"),
        accounts: [
          { name: "pool" },
          { name: "position", writable: true },
          { name: "bin_array", writable: true },
          { name: "owner", signer: true },
        ],
        args: [
          { name: "mode", type: "u8" },
        ],
      },
      {
        name: "pause_pool",
        discriminator: ixDisc("pause_pool"),
        accounts: [
          { name: "pool", writable: true },
          { name: "authority", signer: true },
        ],
        args: [],
      },
      {
        name: "unpause_pool",
        discriminator: ixDisc("unpause_pool"),
        accounts: [
          { name: "pool", writable: true },
          { name: "authority", signer: true },
        ],
        args: [],
      },
      {
        name: "configure_shift",
        discriminator: ixDisc("configure_shift"),
        accounts: [
          { name: "pool", writable: true },
          { name: "authority", signer: true },
        ],
        args: [
          { name: "shift_enabled", type: "u8" },
          { name: "shift_default_mode", type: "u8" },
          { name: "max_shift_bins", type: "u8" },
          { name: "shift_cooldown_slots", type: "u64" },
        ],
      },
      {
        name: "claim_protocol_fees",
        discriminator: ixDisc("claim_protocol_fees"),
        accounts: [
          { name: "pool", writable: true },
          { name: "token_vault_x", writable: true },
          { name: "token_vault_y", writable: true },
          { name: "recipient_x", writable: true },
          { name: "recipient_y", writable: true },
          { name: "authority", signer: true },
          { name: "token_program", address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
        ],
        args: [],
      },
    ],
    accounts: [
      {
        name: "PoolState",
        discriminator: acctDisc("PoolState"),
      },
      {
        name: "BinArray",
        discriminator: acctDisc("BinArray"),
      },
      {
        name: "TickMap",
        discriminator: acctDisc("TickMap"),
      },
      {
        name: "Position",
        discriminator: acctDisc("Position"),
      },
    ],
    types: [
      {
        name: "PoolState",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "authority", type: "pubkey" },
            { name: "token_mint_x", type: "pubkey" },
            { name: "token_mint_y", type: "pubkey" },
            { name: "token_vault_x", type: "pubkey" },
            { name: "token_vault_y", type: "pubkey" },
            { name: "active_bin_id", type: "i32" },
            { name: "bin_step", type: "u16" },
            { name: "protocol_fee_bps", type: "u16" },
            { name: "lp_fee_bps", type: "u16" },
            { name: "padding1", type: { array: ["u8", 6] as [string, number] } },
            { name: "total_liquidity_x", type: "u64" },
            { name: "total_liquidity_y", type: "u64" },
            { name: "fee_growth_global_x", type: "u128" },
            { name: "fee_growth_global_y", type: "u128" },
            { name: "protocol_fees_x", type: "u64" },
            { name: "protocol_fees_y", type: "u64" },
            { name: "is_paused", type: "u8" },
            { name: "bump", type: "u8" },
            { name: "padding2", type: { array: ["u8", 6] as [string, number] } },
            { name: "shift_enabled", type: "u8" },
            { name: "shift_default_mode", type: "u8" },
            { name: "max_shift_bins", type: "u8" },
            { name: "shift_padding", type: { array: ["u8", 5] as [string, number] } },
            { name: "shift_cooldown_slots", type: "u64" },
            { name: "reserved", type: { array: ["u8", 112] as [string, number] } },
          ],
        },
      },
      {
        name: "Bin",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "liquidity_x", type: "u64" },
            { name: "liquidity_y", type: "u64" },
            { name: "fee_growth_x", type: "u128" },
            { name: "fee_growth_y", type: "u128" },
            { name: "shift_liquidity_x", type: "u64" },
            { name: "shift_liquidity_y", type: "u64" },
          ],
        },
      },
      {
        name: "BinArray",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "index", type: "i32" },
            { name: "bump", type: "u8" },
            { name: "padding", type: { array: ["u8", 3] as [string, number] } },
            {
              name: "bins",
              type: {
                array: [{ defined: { name: "Bin" } }, 64] as [
                  { defined: { name: string } },
                  number
                ],
              },
            },
            { name: "active_bins", type: "u64" },
            { name: "reserved", type: { array: ["u8", 56] as [string, number] } },
          ],
        },
      },
      {
        name: "TickMap",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "bitmap", type: { array: ["u64", 14] as [string, number] } },
            { name: "bump", type: "u8" },
            { name: "padding", type: { array: ["u8", 7] as [string, number] } },
            { name: "reserved", type: { array: ["u8", 64] as [string, number] } },
          ],
        },
      },
      {
        name: "Position",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "owner", type: "pubkey" },
            { name: "pool", type: "pubkey" },
            { name: "lower_bin_id", type: "i32" },
            { name: "upper_bin_id", type: "i32" },
            { name: "liquidity_shares", type: { array: ["u64", 64] as [string, number] } },
            { name: "fee_checkpoint_x", type: { array: ["u128", 64] as [string, number] } },
            { name: "fee_checkpoint_y", type: { array: ["u128", 64] as [string, number] } },
            { name: "fees_owed_x", type: "u64" },
            { name: "fees_owed_y", type: "u64" },
            { name: "bump", type: "u8" },
            { name: "shift_mode", type: "u8" },
            { name: "padding", type: { array: ["u8", 6] as [string, number] } },
          ],
        },
      },
      {
        name: "LiquidityParam",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "bin_id", type: "i32" },
            { name: "amount_x", type: "u64" },
            { name: "amount_y", type: "u64" },
          ],
        },
      },
      {
        name: "PoolCreated",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "authority", type: "pubkey" },
            { name: "token_mint_x", type: "pubkey" },
            { name: "token_mint_y", type: "pubkey" },
            { name: "bin_step", type: "u16" },
            { name: "active_bin_id", type: "i32" },
          ],
        },
      },
      {
        name: "LiquidityAdded",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "position", type: "pubkey" },
            { name: "owner", type: "pubkey" },
            { name: "total_x", type: "u64" },
            { name: "total_y", type: "u64" },
            { name: "bin_count", type: "u8" },
          ],
        },
      },
      {
        name: "LiquidityRemoved",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "position", type: "pubkey" },
            { name: "owner", type: "pubkey" },
            { name: "total_x", type: "u64" },
            { name: "total_y", type: "u64" },
            { name: "bin_count", type: "u8" },
          ],
        },
      },
      {
        name: "SwapExecuted",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "user", type: "pubkey" },
            { name: "amount_in", type: "u64" },
            { name: "amount_out", type: "u64" },
            { name: "fee", type: "u64" },
            { name: "swap_x_to_y", type: "bool" },
            { name: "active_bin_id", type: "i32" },
          ],
        },
      },
      {
        name: "LiquidityMoved",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "position", type: "pubkey" },
            { name: "owner", type: "pubkey" },
            { name: "move_count", type: "u8" },
          ],
        },
      },
      {
        name: "FeesClaimed",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "position", type: "pubkey" },
            { name: "owner", type: "pubkey" },
            { name: "fees_x", type: "u64" },
            { name: "fees_y", type: "u64" },
          ],
        },
      },
      {
        name: "ProtocolFeesClaimed",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "authority", type: "pubkey" },
            { name: "fees_x", type: "u64" },
            { name: "fees_y", type: "u64" },
          ],
        },
      },
      {
        name: "PositionClosed",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "position", type: "pubkey" },
            { name: "owner", type: "pubkey" },
          ],
        },
      },
      {
        name: "PoolPausedEvent",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "authority", type: "pubkey" },
            { name: "paused", type: "bool" },
          ],
        },
      },
      {
        name: "ShiftModeChanged",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "position", type: "pubkey" },
            { name: "old_mode", type: "u8" },
            { name: "new_mode", type: "u8" },
          ],
        },
      },
      {
        name: "ShiftConfigured",
        type: {
          kind: "struct" as const,
          fields: [
            { name: "pool", type: "pubkey" },
            { name: "authority", type: "pubkey" },
            { name: "shift_enabled", type: "u8" },
            { name: "shift_default_mode", type: "u8" },
            { name: "max_shift_bins", type: "u8" },
            { name: "shift_cooldown_slots", type: "u64" },
          ],
        },
      },
    ],
    errors: [
      { code: 6000, name: "InvalidBinStep", msg: "Bin step must be between 1 and 500" },
      { code: 6001, name: "ExcessiveFee", msg: "Fee exceeds maximum allowed (1000 bps = 10%)" },
      { code: 6002, name: "SlippageExceeded", msg: "Slippage tolerance exceeded" },
      { code: 6003, name: "InsufficientLiquidity", msg: "Insufficient liquidity in bin" },
      { code: 6004, name: "BinIndexOutOfRange", msg: "Bin index out of range" },
      { code: 6005, name: "EmptyPosition", msg: "Position has no liquidity in specified bin" },
      { code: 6006, name: "MaxBinsExceeded", msg: "Maximum bins per position exceeded" },
      { code: 6007, name: "PoolPaused", msg: "Pool is paused" },
      { code: 6008, name: "InvalidBinArrayIndex", msg: "Invalid bin array index" },
      { code: 6009, name: "MathOverflow", msg: "Arithmetic overflow" },
      { code: 6010, name: "SwapAmountTooSmall", msg: "Swap amount too small" },
      { code: 6011, name: "MaxCrossingsExceeded", msg: "Maximum bin crossings exceeded" },
      { code: 6012, name: "MismatchedBinCounts", msg: "Source and destination bin counts must match" },
      { code: 6013, name: "Unauthorized", msg: "Unauthorized" },
      { code: 6014, name: "InvalidTokenPair", msg: "Invalid token pair" },
      { code: 6015, name: "ActiveBinIdOutOfRange", msg: "Active bin ID out of range" },
      { code: 6016, name: "PositionNotEmpty", msg: "Position still has liquidity or unclaimed fees" },
      { code: 6017, name: "InvalidShiftMode", msg: "Invalid shift mode (must be 0-3)" },
      { code: 6018, name: "ShiftNotEnabled", msg: "Bin shifting is not enabled on this pool" },
      { code: 6019, name: "InvalidBinArray", msg: "Bin array does not cover this position's range" },
    ],
    events: [
      {
        name: "PoolCreated",
        discriminator: eventDisc("PoolCreated"),
      },
      {
        name: "LiquidityAdded",
        discriminator: eventDisc("LiquidityAdded"),
      },
      {
        name: "LiquidityRemoved",
        discriminator: eventDisc("LiquidityRemoved"),
      },
      {
        name: "SwapExecuted",
        discriminator: eventDisc("SwapExecuted"),
      },
      {
        name: "LiquidityMoved",
        discriminator: eventDisc("LiquidityMoved"),
      },
      {
        name: "FeesClaimed",
        discriminator: eventDisc("FeesClaimed"),
      },
      {
        name: "ProtocolFeesClaimed",
        discriminator: eventDisc("ProtocolFeesClaimed"),
      },
      {
        name: "PositionClosed",
        discriminator: eventDisc("PositionClosed"),
      },
      {
        name: "PoolPausedEvent",
        discriminator: eventDisc("PoolPausedEvent"),
      },
      {
        name: "ShiftModeChanged",
        discriminator: eventDisc("ShiftModeChanged"),
      },
      {
        name: "ShiftConfigured",
        discriminator: eventDisc("ShiftConfigured"),
      },
    ],
  } as unknown as Idl;
}

/** Pre-built IDL instance (discriminators computed once at import time). */
export const VELOCITY_IDL = buildIdl();
