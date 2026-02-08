# Velocity AMM

The first fully on-chain dynamic bin shifting AMM on Solana. Concentrated liquidity that automatically follows price — no keepers, no bots, no off-chain infrastructure.

## Overview

Velocity is a bin-based concentrated liquidity AMM inspired by Maverick's directional liquidity model. LPs deposit into discrete price bins and opt into **shift modes** (right, left, both) that automatically reposition their liquidity as the market price moves — atomically during swaps, with ~20-30 CU overhead per bin crossing. All on-chain math uses Q64.64 fixed-point arithmetic with zero heap allocation.

**Program ID:** `AZT6LbAaaGMZsr7WXVGey5NuNskZzqjuzp66S5fFfdMo`

## Architecture

The program is structured around four core account types:

| Account | Size | Purpose |
|---------|------|---------|
| `PoolState` | 376 bytes | Pool configuration, active bin, fee accumulators, shift config |
| `BinArray` | 4,200 bytes | 64 contiguous bins with liquidity, fees, and shift tracking per bin |
| `TickMap` | 216 bytes | 896-bit bitmap for O(1) active-bin lookup via hardware intrinsics |
| `Position` | 2,656 bytes | LP's liquidity shares across up to 64 bins, fee checkpoints, shift mode |

### Zero-Copy Design

Every account uses `#[account(zero_copy(unsafe))]` with `#[repr(C)]` layout. Fields are explicitly padded to 8-byte alignment boundaries. This eliminates deserialization overhead: Anchor maps the account data directly into a typed reference without copying. All accounts include `_reserved` fields for future upgrades without reallocation.

### Bin Model

Each bin represents a discrete price point. The price of bin `i` is:

```
price(i) = (1 + binStep / 10000) ^ i
```

Bins store token X and token Y liquidity independently. The active bin is the only bin that can contain both tokens simultaneously. Bins below the active bin hold only token Y; bins above hold only token X.

### TickMap Bitmap

The TickMap uses a `[u64; 14]` array (896 bits) to track which bins contain liquidity. Finding the next active bin during a swap is O(1) per 64-bin word using `trailing_zeros()` / `leading_zeros()` hardware intrinsics, bounded by 14 words total.

### Fee Model

Fees are tracked using Q64.64 fixed-point fee-growth accumulators (same approach as Uniswap V3). Global accumulators increment on each swap; positions checkpoint the accumulator on update and compute owed fees via wrapping subtraction. This supports arbitrary precision without per-position storage updates on every trade.

## Instructions

Pool setup is a 5-step process, followed by core AMM operations:

| Instruction | Description | CU Budget |
|-------------|-------------|-----------|
| `initialize_pool` | Create a new pool with bin step, active bin, and fee parameters | < 15,000 |
| `initialize_tick_map` | Create bitmap for active bin tracking | < 15,000 |
| `initialize_vaults` | Create PDA-owned token vaults for pool | < 45,000 |
| `initialize_bin_array` | Create storage for 64 contiguous bins | < 15,000 |
| `initialize_position` | Create LP position account (must call before add_liquidity) | < 15,000 |
| `add_liquidity` | Deposit tokens into specified bins with per-bin amounts | < 40,000 |
| `remove_liquidity` | Withdraw tokens from a position's bins | < 35,000 |
| `swap` | Execute a swap through the pool (up to 4 bin crossings) | < 80,000 |
| `claim_fees` | Collect accumulated trading fees from a position | < 20,000 |
| `move_liquidity` | Manually shift liquidity between bins (keeper fallback) | < 150,000 |
| `set_shift_mode` | Set position's shift mode (static/right/left/both) | < 15,000 |
| `pause_pool` | Emergency pause (authority only) | < 10,000 |
| `unpause_pool` | Resume pool operations (authority only) | < 10,000 |
| `claim_protocol_fees` | Withdraw accumulated protocol fees (authority only) | < 30,000 |
| `configure_shift` | Enable/configure bin shifting parameters (authority only) | < 10,000 |
| `close_position` | Close empty position and reclaim rent | < 15,000 |

16 instructions total. CU targets are enforced through zero-copy accounts, fixed-size arrays, no heap allocation in hot paths, and bitmap-based O(1) bin traversal.

## On-Chain Dynamic Bin Shifting

The core differentiator: liquidity shifts happen **atomically during swaps** with no external keeper or bot required. When a swap crosses a bin boundary, the program automatically moves shift-enabled liquidity to the next active bin.

### How It Works

Each bin stores separate `shift_liquidity_x` / `shift_liquidity_y` fields alongside the total liquidity. When an LP calls `set_shift_mode`, their liquidity is registered as shiftable. During swaps, if a bin is exhausted and the next bin is found:

1. The shift liquidity is subtracted from the exhausted bin (~5 CU)
2. The shift liquidity is added to the destination bin (~5 CU)
3. The active_bins bitmap is updated (~10 CU)

**Total overhead: ~20-30 CU per bin crossing.** Well within the 80K CU budget for cross-bin swaps.

### Shift Modes

| Mode | Value | Behavior |
|------|-------|----------|
| Static | 0 | No shifting (default) |
| Right | 1 | Shift when price moves up (X-to-Y swaps) |
| Left | 2 | Shift when price moves down (Y-to-X swaps) |
| Both | 3 | Shift in either direction |

### Design vs. Maverick

| Maverick (EVM) | Velocity (Solana) |
|----------------|-------------------|
| Merge stack (linked list of merged bins) | Per-bin liquidity split (O(1) inline) |
| TWAP-triggered (once per block) | Per-swap (every bin crossing) |
| 4 bins per tick | 1 bin per slot, static/shift split within |
| LPs resolve merge chain on withdrawal | No merge chain needed |
| ~20K gas per SSTORE | ~1-5 CU per zero-copy write |

### Manual Shifting

`move_liquidity` is still available for manual repositioning without withdraw/re-deposit. This serves as a fallback and enables custom strategies beyond the built-in shift modes.

## SDK

TypeScript SDK under `sdk/` with inline IDL (Anchor IDL generation is incompatible with the Solana rustc toolchain).

```typescript
import { VelocityClient } from "@velocity-amm/sdk";

const client = new VelocityClient(provider);

// Create a pool (steps 1-4: pool + tick map + vaults + bin array)
const pool = await client.createPool(mintX, mintY, 10, 0, 30, 20);

// Initialize position and add liquidity
await client.initializePosition(pool, 0);
await client.addLiquidity(pool, 0, [
  { binId: 0, amountX: new BN(1_000_000), amountY: new BN(1_000_000) },
], 0, userTokenX, userTokenY);

// Swap X for Y
await client.swap(pool, 0, new BN(100_000), new BN(0), true, userIn, userOut);

// Enable shifting on the pool (authority only)
await client.configureShift(pool, 1, 3, 4, new BN(0)); // enabled, both, max 4 bins, no cooldown

// Opt position into dynamic shifting — liquidity auto-follows price on swaps
await client.setShiftMode(pool, 0, 3); // 3 = both directions

// Manual repositioning (still available)
await client.moveLiquidity(pool, 0, 0, [0], [1], [new BN(500_000)]);
```

## Quick Start

### Prerequisites

- Rust 1.75+ with the Solana BPF toolchain
- Solana CLI 1.18+
- Anchor 0.30.1
- Node.js 18+ and Yarn

### Build

```bash
# Pin deps for Solana rustc compatibility
cargo update -p blake3 --precise 1.5.5
cargo update -p proc-macro2 --precise 1.0.87

# Build (IDL gen broken, use --no-idl)
anchor build --no-idl
```

### Test

```bash
# Rust unit tests (30 tests)
cargo test -p velocity-amm

# Bankrun integration tests (27 tests)
yarn test
```

Tests use `solana-bankrun` for fast, deterministic execution without a local validator.

### Deploy

```bash
# Devnet
solana config set --url devnet
solana airdrop 5
anchor deploy --provider.cluster devnet

# Mainnet
solana config set --url mainnet-beta
anchor deploy --provider.cluster mainnet
```

## Testing

- **30 Rust unit tests** — Q64.64 math, bitmap operations, fee accumulators
- **27 bankrun integration tests** — Full instruction coverage via `solana-bankrun`
  - 9 initialization tests (pool, tick map, vaults, validation)
  - 5 liquidity tests (add, remove, multi-bin, edge cases)
  - 5 swap tests (X-to-Y, Y-to-X, slippage, fees, bin crossing)
  - 3 move liquidity tests (basic move, multi-bin, position tracking)
  - 2 fee tests (per-bin fee claiming, fee checkpoint correctness)
  - 3 bin shifting tests (set_shift_mode, shift-on-swap, static-no-shift)

## Project Structure

```
velocity-amm/
  programs/velocity-amm/src/
    lib.rs                    # Program entrypoint, 16 instructions
    errors.rs                 # Error codes (VelocityError enum)
    state/
      pool.rs                 # PoolState (376 bytes, zero-copy, shift config)
      bin_array.rs            # BinArray with 64 Bin structs (4,200 bytes)
      tick_map.rs             # TickMap bitmap (216 bytes)
      position.rs             # Position with liquidity shares + shift mode (2,656 bytes)
    math/
      bin_math.rs             # Q64.64 price computation, swap math
      bitmap.rs               # set/clear/next_set_bit/popcount on [u64; 14]
      fee_math.rs             # Fee growth accumulators, wrapping arithmetic
    instructions/
      initialize_pool.rs      # Create pool PDA
      initialize_tick_map.rs  # Create bitmap PDA
      initialize_vaults.rs    # Create token vault PDAs
      initialize_bin_array.rs # Create bin storage PDA
      initialize_position.rs  # Create LP position PDA
      add_liquidity.rs        # Deposit tokens to bins (with shift tracking)
      swap.rs                 # Token exchange with inline bin shifting
      remove_liquidity.rs     # Withdraw from bins (proportional shift removal)
      claim_fees.rs           # Collect trading fees
      move_liquidity.rs       # Manual bin shifting (with shift tracking)
      set_shift_mode.rs       # Set position shift mode (static/right/left/both)
      admin.rs                # pause/unpause + claim protocol fees + configure_shift
      close_position.rs       # Close empty position, reclaim rent
  sdk/src/                    # TypeScript SDK (7 modules)
    client.ts                 # VelocityClient class (incl. setShiftMode, configureShift)
    idl.ts                    # Inline IDL definition
    pda.ts                    # PDA derivation helpers
    math.ts                   # Q64.64 math in BN.js
    types.ts                  # TypeScript interfaces (incl. ShiftMode)
    constants.ts              # Program constants
    index.ts                  # Barrel export
  tests/                      # solana-bankrun integration tests
    helpers.ts                # Test utilities, instruction builders
    initialize.test.ts        # Pool setup tests
    liquidity.test.ts         # Add/remove liquidity tests
    swap.test.ts              # Swap tests
    move_liquidity.test.ts    # Manual shifting tests
    fees.test.ts              # Per-bin fee tests
    shift.test.ts             # On-chain bin shifting tests
```

## License

MIT
