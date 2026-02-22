# MnM Titan Adapter

Titan `TradingVenue` implementation for the MnM DLMM protocol.

## Overview

This crate implements Titan's `TradingVenue`, `FromAccount`, and `AddressLookupTableTrait` traits, enabling Titan's routing engine to discover MnM pools, compute off-chain quotes, and build swap instructions.

## Architecture

```
Titan Router
    ↓ TradingVenue trait
mnm-titan-adapter (this crate)
    ↓ uses
mnm-amm-core (pure off-chain quote engine, no Solana deps)
```

## Key Features

- **Zero-input safe quoting** — `quote()` handles `amount = 0` gracefully
- **No heap allocation in quote()** — meets Titan's real-time quoting requirement (<0.1ms)
- **Token-2022 support** — correct ATA derivation and token program resolution
- **Dynamic BinArray loading** — automatically adjusts which BinArrays to fetch as active bin moves
- **Bin shifting awareness** — works with MnM's proprietary bin-shifting mechanism

## Program ID

**Mainnet:** `MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5`

## Running Tests

Tests require:
1. `SOLANA_RPC_URL` environment variable pointing to a Solana mainnet RPC
2. The MnM program `.so` binary at `programs/MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5.so` (for simulation tests)
3. A MnM pool with liquidity (currently `J7bVBsCeBJmF4p7BQBqMNr6jU5RVNXPTdRyNtnD7h3Br` — SOL/USDC)

```bash
SOLANA_RPC_URL=https://your-rpc-url cargo test -- --nocapture
```

## Account Layout (Swap Instruction)

| Index | Account         | Writable | Signer |
|-------|----------------|----------|--------|
| 0     | Pool           | ✓        |        |
| 1     | Tick Map       | ✓        |        |
| 2     | BinArray       | ✓        |        |
| 3     | Token Mint X   |          |        |
| 4     | Token Mint Y   |          |        |
| 5     | Token Vault X  | ✓        |        |
| 6     | Token Vault Y  | ✓        |        |
| 7     | User Token In  | ✓        |        |
| 8     | User Token Out | ✓        |        |
| 9     | User (signer)  |          | ✓      |
| 10    | Token Prog In  |          |        |
| 11    | Token Prog Out |          |        |
