# MnM DLMM — Jupiter AMM Adapter

Jupiter AMM interface implementation for the **MnM DLMM** (Dynamic Liquidity Market Maker) protocol on Solana.

## Overview

MnM DLMM is a concentrated liquidity AMM with **bin shifting** — bins automatically reposition with trades to keep liquidity around the active price. This adapter allows Jupiter's routing engine to discover MnM pools, get quotes, and build swap instructions.

### Key Features

- **Bin-based concentrated liquidity** with 5 fee tiers (1bps–100bps)
- **Bin shifting** — automatic liquidity repositioning on trades
- **Token-2022 support** — handles both SPL Token and Token-2022 mints
- **Cross-BinArray quoting** — simulates swaps across multiple bin arrays for large trades
- **Zero Solana SDK dependency** in core quote engine (pure math)

## Architecture

```
Jupiter Core
    ↓ Amm trait
crates/jupiter-adapter (this crate)
    ↓ uses
crates/amm-core (pure off-chain quote simulation)
```

| Crate | Purpose | Tests |
|-------|---------|-------|
| `mnm-amm-core` | Off-chain swap simulation engine — pure math, no Solana deps | 12 passing |
| `mnm-amm-cpi` | CPI instruction builders, PDA derivation | 2 passing |
| `mnm-jupiter-adapter` | Jupiter `Amm` trait implementation | 6 passing |

## Program Details

- **Program ID:** `MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5`
- **Network:** Solana Mainnet
- **Anchor version:** 0.31.1
- **Swap discriminator:** `[0xf8, 0xc6, 0x9e, 0x91, 0xe1, 0x75, 0x87, 0xc8]` (SHA-256 of `global:swap`)

### Swap Instruction Accounts (12 total)

| # | Account | Mutable | Signer | Description |
|---|---------|---------|--------|-------------|
| 0 | `pool` | ✅ | | Pool state PDA |
| 1 | `tick_map` | ✅ | | Tick bitmap PDA |
| 2 | `bin_array` | ✅ | | BinArray containing active bin |
| 3 | `token_mint_x` | | | Token X mint |
| 4 | `token_mint_y` | | | Token Y mint |
| 5 | `token_vault_x` | ✅ | | Pool vault for token X |
| 6 | `token_vault_y` | ✅ | | Pool vault for token Y |
| 7 | `user_token_in` | ✅ | | User's source token account |
| 8 | `user_token_out` | ✅ | | User's destination token account |
| 9 | `user` | | ✅ | User/authority signing the swap |
| 10 | `token_program_in` | | | Token program for input token |
| 11 | `token_program_out` | | | Token program for output token |

### Swap Instruction Data

```rust
struct SwapArgs {
    amount_in: u64,       // Amount of input token
    min_amount_out: u64,  // Minimum output (slippage protection)
    swap_x_to_y: bool,    // Swap direction
}
// Total: 8 (discriminator) + 8 + 8 + 1 = 25 bytes
```

## PDA Seeds

| Account | Seeds |
|---------|-------|
| Pool | `["pool", mint_x, mint_y, bin_step_le_bytes]` |
| Tick Map | `["tick_map", pool]` |
| BinArray(i) | `["bin_array", pool, index_le_bytes]` |
| Vault X | `["vault_x", pool]` |
| Vault Y | `["vault_y", pool]` |

## How It Works

1. **Discovery:** Jupiter indexes MnM pool accounts by program owner (`MnMRzP...`)
2. **`from_keyed_account`:** Deserializes `PoolState` from raw account data (skips 8-byte Anchor discriminator)
3. **`get_accounts_to_update`:** Returns pool address + BinArray PDAs around active bin (±1 array = 3 arrays)
4. **`update`:** Deserializes fresh pool state and BinArrays for quote simulation; recomputes BinArray keys if active bin shifted
5. **`quote`:** Runs off-chain swap simulation via `amm-core::simulate_swap_multi` — traverses bins, applies fees, handles cross-array swaps
6. **`get_swap_and_account_metas`:** Returns 12 account metas matching the on-chain swap instruction layout

## Pool State Layout

```
PoolState (384 bytes after 8-byte discriminator):
  authority:          [u8; 32]
  token_mint_x:       [u8; 32]
  token_mint_y:       [u8; 32]
  token_vault_x:      [u8; 32]
  token_vault_y:      [u8; 32]
  active_bin_id:      i32
  bin_step:           u16
  protocol_fee_bps:   u16
  lp_fee_bps:         u16
  ...padding + shift config + reserved...
  token_program_x:    [u8; 32]
  token_program_y:    [u8; 32]
```

## Building

```bash
cd crates/jupiter-adapter
cargo check   # Compiles clean
cargo test    # 6 tests pass
```

**Note:** This crate is excluded from the main Anchor workspace to avoid dependency conflicts. Compile it independently.

## Testing

The adapter includes unit tests for:
- BinArray key computation from active bin
- PDA derivation consistency
- Token program resolution (SPL Token vs Token-2022)

For integration testing against a live pool, use:
```bash
cd mainnet/cmd
npx ts-node compare-quotes.ts --pool <POOL_ADDRESS>
```

## Security

- **Audit:** Internal security audit completed (see `mainnet/SECURITY-AUDIT-FRONTEND.md`)
- **Fuzz testing:** 260M+ iterations on core swap logic with 7 invariants
- **Test suite:** 48/48 on-chain program tests passing
- **No hardcoded secrets** in any crate

## Links

- **Repository:** https://github.com/JoeStrangeQ/mnm-amm
- **Program (Explorer):** https://explorer.solana.com/address/MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5
- **Team:** MnM Labs (https://mnm.ag)

## Integration Notes for Jupiter Team

1. **New `Swap` variant needed:** `MnmDlmm` (currently using `MeteoraDlmm` as placeholder)
2. **Dynamic accounts:** `has_dynamic_accounts()` returns `true` because BinArray PDAs change as active bin moves
3. **ExactOut not supported:** Only `ExactIn` swap mode
4. **Fee model:** Fees are deducted from input token (fee_mint = input_mint)
5. **Cross-array swaps:** The adapter requests ±1 adjacent BinArrays for quoting; the on-chain instruction takes a single BinArray (the active one)
