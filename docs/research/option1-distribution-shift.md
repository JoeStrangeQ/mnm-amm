# Option 1: Distribution-Preserving Bin Shift — Feasibility Analysis

**Date:** 2026-02-23  
**Status:** ⚠️ Feasible with significant caveats  
**TL;DR:** The core idea works but requires a fundamental redesign of how shifts interact with shared bins. The "shared bin problem" is the critical blocker — it cannot be solved cleanly within the current architecture without per-position liquidity tracking in bins.

---

## 1. The Current Problem (Recap)

When a bin is exhausted during a swap (lines 297-345 of `swap.rs`), the shift logic:
1. Takes `shift_liquidity_x/y` from the exhausted bin
2. Dumps it ALL into the **single next bin**
3. After a few crossings, a 10-bin distribution collapses into 1-2 bins

This is because the shift is **bin-level** — it moves whatever `shift_liquidity` is in the exhausted bin, with no knowledge of which positions contributed or what shape they intended.

## 2. Proposed Architecture: Distribution-Preserving Shift

### 2.1 Core Concept

Instead of shifting liquidity at the **bin level** during swaps, shift at the **position level** as a separate operation:

1. **Position stores its distribution weights** — e.g., `[10%, 20%, 40%, 20%, 10%]` across its bin range
2. When a shift triggers, the position's `lower_bin_id` and `upper_bin_id` both move by ±1
3. Liquidity is **removed** from old bins and **added** to new bins according to the stored weights
4. The shape is perfectly preserved

### 2.2 Where to Store Distribution Weights

**Option A: In the Position account (recommended)**

Current Position is 3,168 bytes. With MAX_BINS_PER_POSITION = 64, we already store per-bin `liquidity_x/y` and fee checkpoints. Distribution weights are implicit — they're the ratios of `liquidity_x[i] + liquidity_y[i]` relative to total.

However, after partial swaps, the per-bin liquidity changes (tokens convert x→y). So we need **original weights** stored separately:

```rust
// Add to Position:
pub distribution_weights: [u16; MAX_BINS_PER_POSITION],  // basis points (0-10000)
// Cost: 64 * 2 = 128 bytes → Position grows from 3,168 to 3,296 bytes
```

**Option B: Derive weights from initial deposit ratios**

Store `total_deposited` and compute weights as `liquidity[i] / total_deposited`. Problem: after fees and swaps, liquidity changes. Weights drift. Not reliable.

**Recommendation:** Option A. 128 bytes is negligible. Store weights at deposit time, they're immutable for the position's lifetime.

### 2.3 When Does the Shift Trigger?

Three options:

| Trigger | Pros | Cons |
|---------|------|------|
| **During swap (current)** | Atomic, no separate tx | Must iterate ALL shift-eligible positions — O(P×N) where P=positions. Impossible in a swap tx. |
| **Crank instruction** | Separated from swap, can be batched | Extra tx, MEV risk, who pays? |
| **Lazy on next interaction** | No extra infra, position owner pays | Shift is delayed, liquidity sits wrong until claimed |

**Critical insight:** The current approach shifts at the bin level (O(1) per crossing) because it doesn't know about individual positions. Distribution-preserving shift MUST know about positions, which means it CANNOT happen inside a swap without passing all affected position accounts.

**Recommendation:** Crank-based or lazy-on-interaction. The swap just records that a bin crossing happened (increment a counter). Positions check the counter on next interaction and shift themselves.

### 2.4 Shift Mechanism (Detailed)

```
Position before shift (bins 100-104, shift_mode=right):
  Bin 100: 10 SOL (10%)
  Bin 101: 20 SOL (20%)  
  Bin 102: 40 SOL (40%)  ← active bin, exhausted by swap
  Bin 103: 20 SOL (20%)
  Bin 104: 10 SOL (10%)

After distribution-preserving shift right by 1:
  Bin 101: 10 SOL (10%)
  Bin 102: 20 SOL (20%)
  Bin 103: 40 SOL (40%)
  Bin 104: 20 SOL (20%)
  Bin 105: 10 SOL (10%)  ← new bin
```

The position's `lower_bin_id` goes 100→101, `upper_bin_id` goes 104→105.

## 3. The Shared Bin Problem (CRITICAL BLOCKER)

### 3.1 The Problem

Bins are **global** — `Bin.liquidity_x` is the sum of ALL positions' contributions. There is no per-position breakdown in the bin.

Current state:
```
Bin 102:
  liquidity_x: 100 SOL total
  shift_liquidity_x: 60 SOL (shift-eligible portion)
  total_shares: 1000
  
  (But we don't know: LP-A owns 40 SOL shift, LP-B owns 20 SOL shift, LP-C owns 40 SOL static)
```

For distribution-preserving shift, we need to:
1. Remove LP-A's specific contribution from bins 100-104
2. Add LP-A's contribution to bins 101-105
3. Without touching LP-B's or LP-C's liquidity

### 3.2 Why This Is Hard

The Position account stores `liquidity_x[i]` per bin — this IS the per-position breakdown. So in theory, we CAN subtract LP-A's contribution from each bin and re-add it shifted.

**But wait** — during swaps, tokens convert. LP-A deposited 40 SOL into bin 102, but after swaps passed through, bin 102 might now hold a mix of SOL and JitoSOL. LP-A's share of that bin is `LP-A.liquidity_x[2] / bin.total_shares * bin.liquidity_x` (proportional).

**Problem: Position.liquidity_x/y is stale after swaps.** It reflects what was deposited, not current state. The actual per-position liquidity must be computed from shares.

### 3.3 The Shares Approach

Currently there's no per-position share tracking in bins. `Bin.total_shares` is global. We'd need:

**Option A: Position tracks its shares per bin**
```rust
pub shares: [u64; MAX_BINS_PER_POSITION],  // 512 more bytes
```
Then LP-A's current liquidity in bin `i` = `position.shares[i] / bin.total_shares * bin.liquidity_x`.

To shift: subtract shares from old bins, add to new bins. The distribution weights determine how to redistribute the total value.

**Option B: Keep using liquidity_x/y as a proxy**

Accept inaccuracy. Subtract `position.liquidity_x[i]` from `bin.liquidity_x`, shift it. Problem: after swaps, `sum(all_positions.liquidity_x[i])` ≠ `bin.liquidity_x` because swaps change the bin's composition without updating positions. This leads to accounting errors — **unacceptable**.

**Recommendation:** Option A with shares. This is a significant change but necessary for correctness.

### 3.4 The Accounting Dance

For a shift-right of Position P covering bins [L, U] → [L+1, U+1]:

```rust
fn shift_position_right(position: &mut Position, bins: &mut [Bin]) {
    // 1. Calculate position's current value in each bin
    let mut values_x = [0u64; MAX_BINS];
    let mut values_y = [0u64; MAX_BINS];
    let mut total_value = 0u128;
    
    for i in 0..position.width() {
        let bin = &bins[position.lower_bin_id + i];
        values_x[i] = position.shares[i] * bin.liquidity_x / bin.total_shares;
        values_y[i] = position.shares[i] * bin.liquidity_y / bin.total_shares;
        total_value += to_value(values_x[i], values_y[i], bin.price);
    }
    
    // 2. Remove position's liquidity from ALL current bins
    for i in 0..position.width() {
        let bin = &mut bins[position.lower_bin_id + i];
        bin.liquidity_x -= values_x[i];
        bin.liquidity_y -= values_y[i];
        bin.total_shares -= position.shares[i];
        bin.shift_liquidity_x -= ...; // proportional
        bin.shift_liquidity_y -= ...;
    }
    
    // 3. Re-add to shifted bins using original distribution weights
    let new_lower = position.lower_bin_id + 1;
    for i in 0..position.width() {
        let bin = &mut bins[new_lower + i];
        let weight = position.distribution_weights[i];
        let add_value = total_value * weight / 10000;
        let (add_x, add_y) = value_to_tokens(add_value, bin.price);
        bin.liquidity_x += add_x;
        bin.liquidity_y += add_y;
        // Issue: need to mint/assign new shares...
    }
    
    // 4. Update position bounds
    position.lower_bin_id += 1;
    position.upper_bin_id += 1;
}
```

### 3.5 The Value Conversion Problem

Here's a **subtle but serious issue**: when shifting from bin 100 to bin 101, the price is different. Bin 100 has price P, bin 101 has price P×(1+step). The same "value" requires different token amounts at different prices.

- In bin 100, 10 SOL at price 100 = $1000 value
- In bin 101, to maintain $1000 value at price 101, you need ~9.9 SOL

This means **shifting changes token quantities**. Where do the extra tokens come from (or go to)? This is a conservation-of-value problem that doesn't exist in the current dumb-shift approach because it just moves raw token amounts.

**This is a fundamental issue.** Options:
1. **Shift raw amounts, not value** — preserves token quantities but distribution "value shape" changes slightly per shift. After 10 shifts, shape distortion is proportional to bin step^10 (negligible for 1bp bins, significant for 100bp bins).
2. **Shift value, adjust quantities** — correct in value terms, but requires rounding and may leave dust. Also requires knowing the price at each bin (calculable from bin_step and bin_id).

**Recommendation:** Shift raw amounts. For typical bin steps (1-100 bps), the distortion per shift is tiny. Simpler and avoids conservation issues.

## 4. On-Chain Constraints

### 4.1 Compute Budget

Distribution shift for 10 bins:
- Read 10 bins: ~10 × 500 = 5,000 CU
- Subtract from 10 bins: ~10 × 1,000 = 10,000 CU  
- Add to 10 bins: ~10 × 1,000 = 10,000 CU
- Share arithmetic (multiply/divide per bin): ~10 × 2,000 = 20,000 CU
- **Total per position: ~45,000 CU**

With 200K CU budget for a swap, we could shift ~4 positions. But a swap shouldn't shift positions — it should just record the crossing. A separate crank with 400K CU could shift ~8 positions.

**Verdict:** ✅ Fits in a dedicated crank tx. ❌ Cannot shift during swap if multiple positions are involved.

### 4.2 Account Size

Current Position: 3,168 bytes. Adding:
- `distribution_weights: [u16; 64]` = 128 bytes
- `shares: [u64; 64]` = 512 bytes  
- `pending_shifts: i32` = 4 bytes (how many shifts are pending)

New Position: ~3,812 bytes. Still under 10KB Solana account limit. ✅

### 4.3 Account Count

A crank instruction to shift one position needs:
- Pool account (1)
- Position account (1)
- BinArray for old range (1-2, depending on boundary)
- BinArray for new range (1-2, could overlap)
- System accounts (1-2)

Worst case: 6-7 accounts per position shift. Well within 64-account limit. ✅

If batching multiple positions in one crank tx: each additional position adds 1 position account + potentially 1-2 more BinArrays. Can batch ~8-10 positions per tx.

### 4.4 Transaction Size

Crank instruction data is minimal (just position pubkey). No significant growth. ✅

## 5. Edge Cases

### 5.1 Shifting Into Occupied Bins

**Scenario:** Position shifts right, bin 105 already has liquidity from other positions.

**Solution:** Just add to it. Bins are designed to be shared. Mint new shares for the position proportional to contribution. This is identical to a new deposit into that bin.

### 5.2 Target BinArray Doesn't Exist

**Scenario:** Position at bins 62-63 shifts right to 63-64. Bin 64 is in the next BinArray (index changes).

**Solution:** The crank instruction must include the target BinArray. If it doesn't exist, create it (costs ~0.04 SOL rent). The cranker pays and can be reimbursed.

**Risk:** If no one creates the BinArray, the shift is blocked. Mitigation: position owner can trigger their own shift.

### 5.3 Conflicting Shift Directions

**Scenario:** LP-A has shift_mode=right, LP-B has shift_mode=left, both share bin 102.

**Solution:** No conflict. Each position shifts independently. LP-A removes their share from bin 102 and adds to 103. LP-B removes their share from 102 and adds to 101. The bin's total just decreases by both amounts then each target bin increases.

### 5.4 Rapid Oscillation

**Scenario:** Price bounces back and forth, triggering 10 shifts in 10 swaps.

**Solution with crank model:** Shifts don't happen instantly — they accumulate as `pending_shifts`. A position with `pending_shifts = +3` means "shift right 3 when someone cranks." This naturally batches oscillations. If price goes right 5 then left 3, pending_shifts = +2, and only 2 net shifts are applied.

**This is a major advantage of the crank model over in-swap shifting.**

### 5.5 Partial Exhaustion

**Scenario:** Only bin 102 is exhausted, but the position spans 100-104.

**Current behavior:** Only bin 102's shift liquidity moves.

**New behavior:** The entire distribution shifts by 1. This means bins 100-101 (not exhausted) also shift. This is correct — the point is to keep the distribution centered around the active price.

### 5.6 Fee Checkpoint Staleness

When a position shifts, its fee checkpoints must be settled first (claim any accrued fees), then reset to the new bins' current fee_growth values. Otherwise fees are lost or double-counted.

## 6. Comparison with Current Approach

| Aspect | Current (bin-level shift) | Proposed (distribution shift) |
|--------|--------------------------|------------------------------|
| **Shape preservation** | ❌ Destroyed after 2-3 crossings | ✅ Perfect preservation |
| **Complexity** | Simple — O(1) per crossing | Complex — O(N) per position per shift |
| **When it runs** | During swap (atomic) | Crank/lazy (separate tx) |
| **Shared bin handling** | Implicit (all shift liq moves) | Explicit (per-position accounting) |
| **Compute cost** | ~5K CU per crossing | ~45K CU per position per shift |
| **Accounts needed** | 0 extra | 1+ position accounts per shift |
| **Latency** | Instant | Delayed until crank |
| **Oscillation handling** | Each crossing shifts (wasteful) | Net shifts batch naturally |
| **Migration** | N/A | Requires new Position struct, new instruction |

## 7. Implementation Sketch

### 7.1 Struct Changes

```rust
// Position — add fields:
pub distribution_weights: [u16; MAX_BINS_PER_POSITION],  // bps, set at deposit
pub shares_per_bin: [u64; MAX_BINS_PER_POSITION],         // LP's shares in each bin
pub pending_shifts: i32,                                    // accumulated net shifts
pub last_observed_crossing: u64,                           // pool's crossing counter when last synced

// Pool — add field:
pub crossing_counter: u64,  // incremented each time active bin changes
pub crossing_direction: i8, // +1 or -1 for last crossing
// Actually need a log of crossings... this gets complicated.
```

**Problem with crossing counter:** A single counter can't capture the sequence of crossings (right, right, left, right = net +2). We need either:
1. A rolling log of recent crossings (bounded buffer)
2. Positions track `last_active_bin_id` and compute shift as `current_active - last_active`

**Option 2 is simpler:** Position stores `anchor_bin_id` (the active bin when position was last synced). On crank, compute `shift = pool.active_bin_id - position.anchor_bin_id`. Apply that many shifts.

Wait — this doesn't work either, because the active bin might have crossed and come back. Need the HIGH WATER MARK of crossings in each direction? No, that's wrong too.

**Actually — rethink the trigger.** The question is: WHEN should a shift-eligible position shift? The current logic shifts when a bin is exhausted. For distribution-preserving shift, the natural trigger is: "the active bin has moved past my position's center."

**Simpler model:** Position has a `center_bin_id`. When `|pool.active_bin_id - position.center_bin_id| >= threshold`, shift the position by the difference. No need to track individual crossings.

```rust
// On crank:
let drift = pool.active_bin_id - position.center_bin_id;
if drift.abs() >= 1 && position.shift_mode != 0 {
    let shift_amount = match position.shift_mode {
        1 => drift.max(0),  // right only: shift if price went right
        2 => drift.min(0),  // left only
        3 => drift,         // both
        _ => 0,
    };
    if shift_amount != 0 {
        apply_distribution_shift(position, bins, shift_amount);
        position.center_bin_id += shift_amount;
    }
}
```

### 7.2 New Instructions

```rust
/// Crank instruction: shift a position to follow price
pub fn crank_shift(ctx: Context<CrankShift>) -> Result<()> {
    let position = &mut ctx.accounts.position;
    let pool = &ctx.accounts.pool;
    
    // 1. Settle fees first
    settle_fees(position, &ctx.accounts.bin_arrays)?;
    
    // 2. Calculate shift
    let drift = pool.active_bin_id - position.center_bin_id;
    let shift = compute_shift(drift, position.shift_mode);
    require!(shift != 0, ErrorCode::NoShiftNeeded);
    
    // 3. Remove liquidity from current bins
    let mut total_value = remove_position_liquidity(position, &mut ctx.accounts.bin_arrays)?;
    
    // 4. Shift bounds
    position.lower_bin_id += shift;
    position.upper_bin_id += shift;
    position.center_bin_id += shift;
    
    // 5. Re-add liquidity using distribution weights
    add_position_liquidity(position, &mut ctx.accounts.bin_arrays, total_value)?;
    
    // 6. Update fee checkpoints to new bins
    reset_fee_checkpoints(position, &ctx.accounts.bin_arrays)?;
    
    Ok(())
}
```

### 7.3 Swap Changes

Minimal changes to swap.rs:
- Remove the current bin-level shift logic (lines 297-345)
- Keep the `shift_liquidity_x/y` tracking for now (or remove entirely)
- The swap just swaps. Shifts happen externally.

Actually — **we still need the swap to handle the case where shift-eligible liquidity exists but hasn't been cranked yet.** If the crank is delayed, stale liquidity sits in the wrong bins. Two options:

1. **Accept the delay** — liquidity is slightly off-center until cranked. For a pegged pair, this might mean 1-2 bps of inefficiency.
2. **Hybrid** — keep the current dumb-shift as a fallback, and let cranks "fix" the distribution periodically.

### 7.4 Migration Path

1. Deploy new program with `crank_shift` instruction and expanded Position struct
2. Existing positions: `distribution_weights` defaults to zero (= no distribution shift, legacy behavior)
3. New positions set weights at deposit time
4. Deprecate old shift logic once all positions migrate
5. Can be done incrementally — both old and new positions coexist

## 8. Feasibility Verdict

### ✅ What Works
- Distribution shape preservation: achievable with per-position crank
- Compute budget: fits easily in a dedicated tx
- Account limits: no issues
- Oscillation batching: natural advantage of crank model

### ⚠️ Significant Challenges
- **Shares tracking**: Need per-position shares per bin (adds 512 bytes to Position). Without this, accounting breaks when swaps change bin composition.
- **Fee settlement**: Must settle fees before shifting, adding complexity
- **Crank infrastructure**: Someone must call `crank_shift` — needs a bot/keeper. Who pays the tx fees?
- **Latency**: Shift is no longer atomic with the swap. In fast-moving markets, liquidity trails price.
- **Value conversion across bins**: Shifting raw amounts is slightly imprecise. Acceptable for small bin steps.

### ❌ Potential Showstoppers
- **No per-position share tracking today**: The current Bin struct has `total_shares` but no per-position breakdown. The Position struct has `liquidity_x/y` but these become stale after swaps. Implementing correct per-position accounting for the shift requires BOTH `shares_per_bin` in Position AND maintaining them correctly during swaps (reduce shares when position withdraws from a bin).
- **Swap must update position shares**: If swaps change bin composition, and we track shares, do we need to update ALL positions' shares on every swap? NO — shares are proportional claims, they don't change when the bin's composition changes. Only total_shares changes when someone deposits/withdraws. ✅ This is fine.

### Final Assessment

**Feasibility: YES, with moderate effort.**

The distribution-preserving shift via crank is architecturally sound. The main costs are:
1. ~640 bytes added to Position (weights + shares)
2. A new `crank_shift` instruction
3. A keeper bot to call cranks
4. Careful fee settlement logic

The shared bin problem is solvable because LP shares are proportional claims — you can remove a position's share from bins without affecting other positions, as long as share accounting is correct.

**Recommended next step:** Prototype the `crank_shift` instruction with hardcoded 10-bin positions and validate the accounting math in a local test. The share arithmetic (especially rounding) is where bugs will hide.
