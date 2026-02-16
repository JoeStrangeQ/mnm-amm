# MnM AMM — Aggregator Integration Roadmap

> Path to getting MnM integrated with Jupiter, Prism, DFlow, and other Solana aggregators.  
> Last updated: 2026-02-16

---

## Current State

### What We Have

**Three crates** provide the aggregator interface:

| Crate | Purpose | Status |
|-------|---------|--------|
| `amm-core` | Pure quote engine — simulates swaps off-chain without Solana SDK | ✅ Working, 12 tests pass |
| `amm-cpi` | CPI instruction builders for other programs to call MnM swap | ✅ Working, 2 tests pass |
| `amm-api` | REST API server (axum) — `/quote`, `/swap`, `/pools`, `/health` | ✅ Compiles, needs cleanup |

**amm-core** (`crates/amm-core/`):
- Mirror of on-chain swap logic (sans token transfers)
- `simulate_swap()` for single BinArray, `simulate_swap_multi()` for cross-array
- Uses `bytemuck` for zero-copy deserialization of on-chain account data
- Pure math: `get_price_from_bin_id`, `compute_swap_amount`, `compute_fee`
- Active bin bitmap traversal via `next_set_bit_u64`

**amm-cpi** (`crates/amm-cpi/`):
- PDA derivation: `find_pool`, `find_tick_map`, `find_bin_array`, `find_vault_x/y`
- `swap_instruction()` builder — produces an `Instruction` with all 12 accounts
- Discriminator: `SHA-256("global:swap")[0..8]` — **needs verification against live program**

**amm-api** (`crates/amm-api/`):
- axum server with endpoints: `/quote`, `/swap`, `/pools`, `/pool/:addr`, `/health`
- Fetches on-chain state via `solana-client` RPC
- Returns JSON with Jupiter-compatible field names (`inputMint`, `outputMint`, `inAmount`, `outAmount`)
- `/swap` returns full instruction with `callerFillIndices` for user account slots

---

## Known Issues (from preflight)

| Issue | Severity | Detail |
|-------|----------|--------|
| **Cross-BinArray quoting** | High | `rpc.rs` only fetches the active bin's BinArray. Large trades crossing array boundaries get underquoted. Fix: fetch adjacent arrays based on swap direction. `simulate_swap_multi` already supports this. |
| **CPI swap discriminator** | High | Using `hash("global:swap")` but Anchor might use `hash("global:swap")` differently. Need to verify the 8-byte discriminator matches the deployed program's IDL. |
| **Placeholder pubkeys in /swap** | Medium | `user_token_in`, `user_token_out`, `user` are `Pubkey::default()`. Documented via `callerFillIndices: [7, 8, 9]` but could confuse integrators. |
| **Warnings in amm-api** | Low | Unused variables/imports. Needs cleanup pass. |
| **No integration test** | High | Nothing verifies off-chain quote matches on-chain result. `compare-quotes.ts` now exists but needs a live pool to test. |

---

## Jupiter Integration

### Priority: 🔴 #1 (Critical for volume)

Jupiter is the dominant Solana aggregator (~80%+ of DEX volume). Two integration paths:

### Path A: Amm Trait Adapter (Recommended)

Jupiter's `jupiter-amm-interface` crate defines an `Amm` trait. Any DEX implementing this gets auto-routed.

```rust
// jupiter-amm-interface::Amm trait (simplified)
pub trait Amm {
    fn label(&self) -> String;
    fn program_id(&self) -> Pubkey;
    fn key(&self) -> Pubkey;  // pool address
    fn get_reserve_mints(&self) -> Vec<Pubkey>;
    fn get_accounts_to_update(&self) -> Vec<Pubkey>;
    fn update(&mut self, accounts: &HashMap<Pubkey, Vec<u8>>) -> Result<()>;
    fn quote(&self, input: &QuoteParams) -> Result<Quote>;
    fn get_swap_and_account_metas(&self, params: &SwapParams) -> Result<SwapAndAccountMetas>;
}
```

**What we need:**
1. Create `crates/jupiter-adapter/` implementing `Amm` for MnM pools
2. `update()` → deserialize PoolState + BinArray(s) from raw account data (already have this in amm-core)
3. `quote()` → call `simulate_swap()` / `simulate_swap_multi()`
4. `get_swap_and_account_metas()` → build instruction accounts (already have in amm-cpi)
5. Submit PR to [jupiter-core repo](https://github.com/jup-ag/jupiter-core) or their integration registry

**Estimated effort:** 2-3 days
**Dependency:** Need at least one live pool with liquidity

### Path B: REST API Integration

Some aggregators accept REST quote APIs instead of native Rust trait implementations.

Our `amm-api` already provides this. Steps:
1. Deploy `amm-api` to a public endpoint (Railway/Fly.io)
2. Contact Jupiter team about REST integration
3. Lower priority since Jupiter prefers native Rust adapters

### Jupiter Submission Process

1. Fork `jupiter-core` (or their designated integration repo)
2. Add MnM adapter crate
3. Include tests showing quote accuracy
4. PR with: description, audit status, TVL, contact info
5. Jupiter team reviews, tests, and enables routing

**Timeline:** 1-2 weeks after adapter code is ready

---

## Prism Aggregator

### Priority: 🟡 #3

Prism uses a similar model to Jupiter but with its own API format.

**Requirements:**
- REST API endpoint returning swap quotes
- Transaction builder returning serialized instructions
- Our `amm-api` is already 80% compatible

**Effort:** 1 day to adapt response format
**Timeline:** After Jupiter integration

---

## DFlow

### Priority: 🟡 #4

DFlow focuses on order flow auctions. Integration is different:

**Requirements:**
- Register as a liquidity venue
- Provide real-time quotes via WebSocket or REST
- Accept order flow from DFlow's auction winners

**Effort:** 2-3 days
**Timeline:** After Jupiter + initial volume proof

---

## Other Aggregators

| Aggregator | Priority | Notes |
|-----------|----------|-------|
| Raydium Aggregator | Low | Primarily routes to Raydium pools |
| Orca Whirlpools | N/A | Competitor, not an aggregator |
| 1inch (Solana) | Low | Limited Solana presence |
| Birdeye | Medium | Discovery/analytics, not routing |

---

## Implementation Plan

### Phase 1: Foundation (Week 1)
- [ ] Fix cross-BinArray fetching in `amm-api/rpc.rs` (fetch adjacent arrays)
- [ ] Verify CPI discriminator against deployed program
- [ ] Clean up `amm-api` warnings
- [ ] Run `compare-quotes.ts` against a live pool
- [ ] Deploy `amm-api` to Railway for public access

### Phase 2: Jupiter Adapter (Week 2)
- [ ] Create `crates/jupiter-adapter/` with `Amm` trait impl
- [ ] Test against `jupiter-amm-interface` latest version
- [ ] Verify quote accuracy matches on-chain within 0.01%
- [ ] Write integration tests
- [ ] Submit PR to Jupiter

### Phase 3: Verification & Launch (Week 3)
- [ ] Jupiter team review
- [ ] Volume monitoring after enable
- [ ] Prism adapter (if there's demand)

### Phase 4: Expand (Month 2+)
- [ ] DFlow integration
- [ ] Multi-pool routing (if we have multiple pools)
- [ ] Performance optimization for high-frequency quoting

---

## Architecture Diagram

```
                    ┌─────────────────┐
                    │   Jupiter Core  │
                    │   (Rust trait)  │
                    └────────┬────────┘
                             │ Amm trait
                    ┌────────▼────────┐
                    │ jupiter-adapter │  ← NEW CRATE
                    └────────┬────────┘
                             │
              ┌──────────────┼──────────────┐
              │              │              │
    ┌─────────▼───┐  ┌──────▼─────┐  ┌────▼─────┐
    │  amm-core   │  │  amm-cpi   │  │ amm-api  │
    │ (quote sim) │  │ (ix build) │  │  (REST)  │
    └─────────────┘  └────────────┘  └──────────┘
              │                              │
              └──────────────┬───────────────┘
                             │ RPC
                    ┌────────▼────────┐
                    │  MnM On-Chain   │
                    │    Program      │
                    └─────────────────┘
```

---

## Key Risks

1. **No live pools yet** — Aggregators need liquidity to route to us. Chicken-and-egg problem.
2. **CPI discriminator mismatch** — If our discriminator is wrong, all swap instructions will fail. Must verify before Jupiter submission.
3. **Quote drift** — If pool state changes between quote and execution, slippage protection catches it, but aggregators may deprioritize us for unreliable quotes.
4. **Single BinArray limitation** — Until cross-array fetching is fixed, large trades will be underquoted, making us uncompetitive vs Orca/Raydium.
