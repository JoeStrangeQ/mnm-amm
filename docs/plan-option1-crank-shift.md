# Implementation Plan: Distribution-Preserving Crank Shift

**Date:** 2026-02-23
**Based on:** `docs/research/option1-distribution-shift.md`
**Status:** DRAFT — awaiting approval

---

## Overview

Replace the current bin-level shift (which collapses distributions) with a **position-level crank shift** that preserves the LP's original liquidity shape.

**Core change:** Swaps no longer shift liquidity. Instead, a `crank_shift` instruction is called afterward (by keeper bot or LP themselves) to move each position's liquidity according to its stored distribution weights.

---

## Phase 1: Position Struct Expansion (Week 1)

### 1.1 Add fields to Position

```rust
// Current: 3,168 bytes → New: 3,816 bytes (+648)
pub struct Position {
    // ... existing fields ...

    // NEW: Per-bin shares (proportional claim on bin liquidity)
    pub shares_per_bin: [u64; MAX_BINS_PER_POSITION],    // +512 bytes

    // NEW: Original distribution weights in bps (set at deposit, immutable)
    pub distribution_weights: [u16; MAX_BINS_PER_POSITION], // +128 bytes

    // NEW: Center bin at last sync (for drift calculation)
    pub center_bin_id: i32,                                 // +4 bytes

    // Adjust _padding to maintain 8-byte alignment                // +4 bytes
}
```

**Migration:** Existing positions get `shares_per_bin = [0; 64]` and `distribution_weights = [0; 64]`, meaning they use legacy behavior. New deposits populate these fields. Realloc existing positions on first interaction.

### 1.2 Update `add_liquidity` to populate new fields

- Compute `distribution_weights[i] = (deposit_value[i] * 10000) / total_deposit_value`
- Compute `shares_per_bin[i]` = shares minted for this deposit in bin `i`
- Set `center_bin_id` = middle of the position's range (or active bin)

### 1.3 Update `remove_liquidity` to use shares

- Current: uses `position.liquidity_x[i]` (stale after swaps)
- New: uses `position.shares_per_bin[i] / bin.total_shares * bin.liquidity_x`
- This is independently valuable — fixes the existing withdrawal accuracy issue

**Deliverable:** Position struct expanded, deposit/withdraw use shares correctly. All existing tests pass with migration path. No shift behavior changes yet.

---

## Phase 2: Remove Bin-Level Shift from Swap (Week 1-2)

### 2.1 Strip shift logic from `swap.rs`

Remove lines ~297-345 (the current `shift_liquidity_x/y` movement during bin exhaustion).

Replace with: nothing. Swaps just swap. The `shift_liquidity_x/y` fields in Bin are kept for now (needed by crank) but swaps don't move them.

### 2.2 Keep shift tracking fields

- `Bin.shift_liquidity_x/y` — still tracks which liquidity is shift-eligible
- `PoolState.last_shift_slot` — repurposed for crank cooldown
- `Position.shift_mode` — still determines if position participates

**Deliverable:** Swaps are simpler and cheaper. Shift-eligible liquidity stays in place until cranked.

---

## Phase 3: `crank_shift` Instruction (Week 2-3)

### 3.1 Instruction definition

```rust
pub fn crank_shift(ctx: Context<CrankShift>) -> Result<()>
```

**Accounts:**
| Account | Type | Description |
|---------|------|-------------|
| pool | `PoolState` | Read-only (need active_bin_id) |
| position | `Position` | Mutable |
| bin_array_old | `BinArray` | Mutable — source bins |
| bin_array_new | `BinArray` | Mutable — target bins (may be same as old) |
| cranker | `Signer` | Pays tx fee (anyone can call) |

### 3.2 Logic

```
1. Compute drift = pool.active_bin_id - position.center_bin_id
2. Apply shift_mode filter:
   - mode 1 (right): shift = max(drift, 0)
   - mode 2 (left):  shift = min(drift, 0)
   - mode 3 (both):  shift = drift
3. If shift == 0, return NoShiftNeeded error
4. Settle accrued fees first (update fees_owed_x/y)
5. For each bin i in position's range:
   a. Compute position's current tokens:
      pos_x = shares_per_bin[i] * bin.liquidity_x / bin.total_shares
      pos_y = shares_per_bin[i] * bin.liquidity_y / bin.total_shares
   b. Subtract from bin: bin.liquidity_x -= pos_x, etc.
   c. Subtract shares: bin.total_shares -= shares_per_bin[i]
   d. Update bin.shift_liquidity_x/y proportionally
   e. If bin now empty, clear active_bins bitmap
6. Shift position bounds: lower_bin_id += shift, upper_bin_id += shift
7. Compute total_value from removed liquidity
8. For each bin i in NEW range:
   a. Compute add amount: total_value * distribution_weights[i] / 10000
   b. Split into token_x/token_y based on bin price and active bin
   c. Add to bin: bin.liquidity_x += add_x, etc.
   d. Mint shares: new_shares = (add_total * bin.total_shares) / bin_total_before
   e. position.shares_per_bin[i] = new_shares
   f. bin.total_shares += new_shares
   g. Update bin.shift_liquidity proportionally
   h. Set active_bins bitmap
9. Update position.center_bin_id += shift
10. Reset fee checkpoints to new bins' fee_growth values
```

### 3.3 Compute budget estimate

| Operation | CU estimate |
|-----------|------------|
| Read pool state | 200 |
| Drift calculation | 100 |
| Fee settlement (10 bins) | 5,000 |
| Remove from 10 bins (read + math + write) | 15,000 |
| Add to 10 bins (read + math + write) | 15,000 |
| Share arithmetic (mul/div per bin × 20) | 10,000 |
| **Total** | **~45,000 CU** |

Fits in 200K CU. Can batch 3-4 positions per tx at 400K CU.

**Deliverable:** Working `crank_shift` instruction with comprehensive tests.

---

## Phase 4: Keeper Bot (Week 3)

### 4.1 Off-chain keeper

Simple TypeScript bot that:
1. Subscribes to pool account changes (or polls every N slots)
2. When `active_bin_id` changes, finds all shift-eligible positions
3. Groups positions by BinArray overlap for batching
4. Sends `crank_shift` txs via Jito bundles (MEV protection)

### 4.2 Self-shift fallback

Any LP can also call `crank_shift` on their own position at any time. The keeper is convenience, not a requirement.

### 4.3 Incentives (future)

Optional: small tip from pool fees to cranker. Not needed for v1 — the protocol runs its own keeper.

**Deliverable:** Keeper bot running, positions shift automatically within seconds of price movement.

---

## Phase 5: Frontend Updates (Week 3-4)

### 5.1 Deposit UI

- Show distribution shape picker (flat, bid-ask, gaussian, custom)
- Display weights preview before deposit
- Store weights on-chain via updated `add_liquidity`

### 5.2 Position display

- Show "pending shift" indicator when position.center_bin_id ≠ pool.active_bin_id
- Show distribution shape visualization (current vs original)
- "Shift Now" button for manual crank

### 5.3 Pool analytics

- Show how many positions are pending shift
- Average shift latency

**Deliverable:** Full UI for distribution-preserving positions.

---

## Migration Strategy

### Existing positions (pre-upgrade)
- `shares_per_bin` = all zeros → triggers legacy behavior
- `distribution_weights` = all zeros → no distribution shift
- Continue working with current (dumb) shift until LP reopens position

### New positions (post-upgrade)  
- Deposit calculates and stores weights + shares
- Immediately eligible for distribution-preserving crank shift

### Gradual cutover
- Phase 2 (removing bin-level shift from swap) is the breaking change
- Existing shift positions will stop auto-shifting
- They must either: (a) close and reopen with new struct, or (b) get migrated via admin instruction

### Admin migration instruction (optional)
```rust
pub fn migrate_position_v2(ctx: Context<MigratePosition>) -> Result<()>
// Reallocs position, computes weights from current liquidity ratios,
// computes shares from current bin total_shares proportions
```

---

## Risk Mitigation

| Risk | Mitigation |
|------|-----------|
| Share arithmetic rounding | Extensive fuzz testing (like existing 260M+ iterations) |
| Keeper downtime → stale positions | Self-shift fallback + anyone can crank |
| Position realloc cost (~0.005 SOL) | Paid by position owner on first interaction |
| BinArray creation for new range | Cranker creates if needed, reimbursed from protocol |
| Fee double-counting during shift | Settle all fees BEFORE shifting (step 4) |
| Binary size growth | Currently 559KB with 585K on-chain — may need another `extend` (~0.2 SOL) |

---

## Timeline Summary

| Week | Phase | Deliverable |
|------|-------|------------|
| 1 | Position struct + share-based withdraw | Correct withdrawal math, tests pass |
| 1-2 | Remove bin-level shift from swap | Simpler swaps, shift logic extracted |
| 2-3 | `crank_shift` instruction | Core feature, comprehensive tests |
| 3 | Keeper bot | Automated shifting |
| 3-4 | Frontend updates | Full UI support |

**Total: ~4 weeks** for a production-ready distribution-preserving shift system.

---

## Testing Plan

1. **Unit tests:** Share arithmetic edge cases (rounding, zero bins, max bins)
2. **Integration tests:** Full cycle: deposit → swap → crank_shift → verify shape preserved
3. **Fuzz tests:** Random deposits/swaps/cranks with invariant checking:
   - `sum(all_positions.shares[i]) == bin.total_shares` for every bin
   - No tokens created or destroyed (conservation)
   - Distribution weights sum to 10000 for every position
4. **Mainnet fork tests:** Test against real pool state with real positions
5. **Migration tests:** Verify existing positions work before and after upgrade
