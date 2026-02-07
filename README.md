# Velocity AMM

A high-performance Dynamic Bin Shifting AMM on Solana, built for concentrated liquidity with O(1) bin operations.

## Overview

Velocity is a bin-based concentrated liquidity AMM inspired by Maverick's directional liquidity model. Liquidity providers deposit into discrete price bins, and the protocol can dynamically shift liquidity between bins as the market price moves. All on-chain math uses Q64.64 fixed-point arithmetic with zero heap allocation.

**Program ID:** `AZT6LbAaaGMZsr7WXVGey5NuNskZzqjuzp66S5fFfdMo`

## Architecture

The program is structured around four core account types:

| Account | Size | Purpose |
|---------|------|---------|
| `PoolState` | 376 bytes | Pool configuration, active bin, global fee accumulators, pause flag |
| `BinArray` | 3,464 bytes | 70 contiguous bins, each holding liquidity + per-bin fee growth |
| `TickMap` | 216 bytes | 896-bit bitmap for O(1) active-bin lookup via hardware intrinsics |
| `Position` | 752 bytes | LP's liquidity shares across up to 70 bins, fee checkpoints |

### Zero-Copy Design

Every account uses `#[account(zero_copy)]` with `#[repr(C)]` layout. Fields are explicitly padded to 8-byte alignment boundaries. This eliminates deserialization overhead: Anchor maps the account data directly into a typed reference without copying. All accounts include `_reserved` fields for future upgrades without reallocation.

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

| Instruction | Description |
|-------------|-------------|
| `initialize_pool` | Create a new pool with bin step, active bin, and fee parameters |
| `add_liquidity` | Deposit tokens into specified bins with per-bin amounts |
| `swap` | Execute a swap through the pool with slippage protection |
| `remove_liquidity` | Withdraw tokens from a position's bins |
| `claim_fees` | Collect accumulated trading fees from a position |
| `move_liquidity` | Shift liquidity between bins (the dynamic shifting engine) |

## CU Budget

| Instruction | Target CU |
|-------------|-----------|
| `initialize_pool` | < 15,000 |
| `add_liquidity` | < 40,000 |
| `swap` (single bin) | < 30,000 |
| `swap` (bin crossing) | < 80,000 |
| `move_liquidity` | < 150,000 |
| `remove_liquidity` | < 35,000 |
| `claim_fees` | < 20,000 |

These targets are enforced through zero-copy accounts, fixed-size arrays, no heap allocation in hot paths, and bitmap-based O(1) bin traversal.

## Quick Start

### Prerequisites

- Rust 1.75+ with the `bpf` target
- Solana CLI 1.18+
- Anchor 0.30.1
- Node.js 18+ and Yarn

### Build

```bash
anchor build
```

### Test

```bash
anchor test
```

Tests use `solana-bankrun` for fast, deterministic execution without a local validator.

### Deploy (localnet)

```bash
anchor deploy
```

## Project Structure

```
velocity-amm/
  programs/
    velocity-amm/
      src/
        lib.rs              # Program entrypoint and instruction dispatch
        errors.rs           # Error codes (VelocityError enum)
        state/
          mod.rs
          pool.rs           # PoolState (376 bytes, zero-copy)
          bin_array.rs       # BinArray with 70 Bin structs (3,464 bytes)
          tick_map.rs        # TickMap bitmap (216 bytes)
          position.rs        # Position with liquidity shares (752 bytes)
        math/
          mod.rs
          bin_math.rs        # Q64.64 price computation, swap math, fee calc
          bitmap.rs          # set/clear/next_set_bit/popcount on [u64; 14]
          fee_math.rs        # Fee growth accumulators, wrapping arithmetic
        instructions/
          mod.rs
          initialize_pool.rs
          add_liquidity.rs
          swap.rs
          remove_liquidity.rs
          claim_fees.rs
          move_liquidity.rs
      Cargo.toml
  sdk/                       # TypeScript SDK (transaction builders, client)
  tests/                     # solana-bankrun integration tests
  docs/
    PROTOCOL_SPEC.md         # Full protocol specification
    MATH.md                  # Mathematical foundations
    SECURITY.md              # Threat model and security considerations
  Anchor.toml
  Cargo.toml
  package.json
```

## Documentation

- [Protocol Specification](docs/PROTOCOL_SPEC.md) -- account layouts, instruction specs, invariants
- [Math Reference](docs/MATH.md) -- Q64.64 arithmetic, binary exponentiation, swap math
- [Security Model](docs/SECURITY.md) -- threat model, overflow protection, access control

## License

MIT
