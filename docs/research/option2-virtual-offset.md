# Option 2: Virtual Offset Bin Shift — Feasibility Analysis

**Date:** 2026-02-23  
**Status:** ❌ Not feasible — fundamental conflict with shared-bin architecture  
**TL;DR:** Virtual offsets sound elegant but break down at the core architectural level. The AMM reads **bins** (global, shared state) during swaps, not positions. A per-position offset cannot be applied when the swap path iterates over bins without loading any position accounts. This option is a dead end.

---

## 1. The Idea

Instead of physically moving liquidity between bins during shifts, store a **virtual offset** per position. When the pool's active bin moves, positions don't relocate liquidity. Instead, the AMM applies the offset when reading a position's bins:

```
effective_bin = stored_bin + offset
```

The offset is updated lazily (on next interaction with the position). The bins themselves never change — only the interpretation of where a position's liquidity "lives."

## 2. Why It Seems Attractive

- **Zero compute during swaps** — no shift logic needed at bin-crossing time
- **Perfect shape preservation** — the distribution never physically moves, so it can't collapse
- **No crank infrastructure** — offset updates are lazy, triggered by position owner
- **Oscillation-proof** — price bouncing back and forth has zero cost; offset is just a number

## 3. The Fatal Flaw: Swaps Read Bins, Not Positions

### 3.1 How Swaps Work Today

The swap loop in `swap.rs` iterates over **bins** in a BinArray:

```
current_bin_id → read bin_array.bins[inner_idx] → consume liquidity_x/y → next bin
```

At no point does the swap load Position accounts. It doesn't need to — bins aggregate all liquidity from all positions. The swap just takes from `bin.liquidity_x` and gives `bin.liquidity_y` (or vice versa).

### 3.2 The Problem

With virtual offsets, Position A thinks its liquidity is in bins 100-104, but with offset +3, it should "effectively" be in bins 103-107. However:

- **The tokens are physically in bins 100-104** (in the BinArray account)
- **The swap reads bins 103-107** expecting liquidity there
- **Bins 103-107 might be empty** because the liquidity was never physically moved

A virtual offset is just a bookkeeping fiction. The swap engine deals in physical reality — the actual `liquidity_x` and `liquidity_y` fields in `Bin` structs. There's no way to apply a per-position offset during swap traversal without fundamentally restructuring how swaps work.

### 3.3 Could We Restructure Swaps?

To make virtual offsets work, the swap would need to:

1. Load ALL shift-eligible positions that might have liquidity in the swap path
2. For each bin the swap touches, compute the **effective** liquidity by summing up each position's contribution adjusted by its offset
3. Route swaps through this virtual view

This is catastrophically expensive:
- **Account loading**: Each position is 3,168 bytes. A pool with 50 positions would need 50 accounts loaded in the swap tx — exceeding Solana's 64-account limit and blowing the 10KB tx size
- **Compute**: For each bin, iterating all positions to compute virtual liquidity is O(P) per bin, O(P×B) per swap. With 50 positions and 10 bins traversed = 500 iterations minimum. At ~2K CU each = 1M CU, 5x over the 200K budget
- **Non-deterministic routing**: The swap path depends on which positions are loaded. Jupiter/aggregators can't quote without knowing all position offsets

**Verdict: Restructuring swaps is not viable on Solana.**

## 4. Variant: Offset Applied at Interaction Time (Lazy Physical Move)

A softer interpretation: the offset is tracked virtually, but when the position owner interacts (deposit, withdraw, claim fees, or a crank calls), the liquidity is **physically moved** according to the accumulated offset.

### 4.1 How This Would Work

1. Pool tracks `active_bin_id` (already exists)
2. Position stores `anchor_active_bin: i32` — the active bin when the position last synced
3. On interaction: `offset = pool.active_bin_id - position.anchor_active_bin`
4. If `offset != 0` and `shift_mode` permits: physically remove liquidity from old bins, re-add to new bins shifted by `offset`
5. Update `anchor_active_bin = pool.active_bin_id`

### 4.2 Analysis

This is **actually just Option 1 (crank model) with a different trigger mechanism**. The "virtual offset" is really just a deferred shift counter. The hard work — physically moving liquidity across bins with correct accounting — is identical to Option 1.

The only difference from Option 1:
- **Trigger**: Lazy (on next position interaction) instead of explicit crank
- **Accumulation**: Multiple bin crossings batch into one offset naturally

But this has a worse problem than Option 1: **stale liquidity**. Between interactions, the position's liquidity sits in the **wrong bins**. Unlike Option 1 where a crank actively moves liquidity, here it just sits until the owner happens to interact. For a passive LP who doesn't touch their position for days, their "shifted" liquidity is actually stuck in the original bins, not following price at all.

**This makes the "shifting" feature completely unreliable.** The whole point of shifting is that liquidity follows price. If it only follows price when the LP manually interacts, it's not automatic shifting — it's manual repositioning with extra steps.

## 5. Variant: Dual-Layer Architecture (Virtual + Physical)

Could we maintain a virtual offset AND a separate "materialized view" of where liquidity should be?

### 5.1 Concept

- BinArrays have physical liquidity (used by swaps)
- Positions have virtual offsets (tracking intent)
- A background process materializes the virtual state into physical bins

This is literally Option 1 with extra indirection. The virtual offset adds no value — the crank still must do the same physical bin manipulation.

## 6. Shared Bin Problem (Compounds the Impossibility)

Even if we could somehow make virtual offsets work during swaps, shared bins create additional unsolvable problems:

### 6.1 Multiple Offsets Per Bin

Bin 102 has liquidity from:
- Position A: 40 SOL, offset +2 (should be "in" bin 104)
- Position B: 30 SOL, offset -1 (should be "in" bin 101)
- Position C: 50 SOL, offset 0 (stays in bin 102)

The physical bin has 120 SOL. The virtual view says bin 102 should have 50 SOL, bin 101 should have 30 SOL, bin 104 should have 40 SOL. But the swap sees 120 SOL in bin 102 and 0 in bins 101 and 104.

There is **no way to reconcile** this without physically moving the tokens.

### 6.2 Fee Accounting

Fees accrue per-bin via `fee_growth_x/y` in the Bin struct. If Position A's liquidity is "virtually" in bin 104 but physically in bin 102, which bin's fee growth applies?

- If bin 102 (physical): Position A earns fees from trades at the wrong price point
- If bin 104 (virtual): The fee growth in bin 104 doesn't reflect Position A's liquidity, because it was never physically there

Both answers are wrong. Fee accounting fundamentally assumes liquidity is where the Bin struct says it is.

## 7. Compute & Space Estimates (For Completeness)

Even though the approach is infeasible, for comparison:

| Metric | Virtual Offset | Option 1 (Crank) |
|--------|---------------|-------------------|
| **New fields in Position** | `anchor_active_bin: i32` (4 bytes) | `distribution_weights: [u16; 64]` (128 bytes), `shares_per_bin: [u64; 64]` (512 bytes), `pending_shifts: i32` (4 bytes) |
| **New fields in Pool** | None | `crossing_counter: u64` (8 bytes) |
| **CU during swap** | 0 (no shift at all) | 0 (shift is separate) |
| **CU for materialization** | ~45K per position (same as Option 1 — you still physically move bins) | ~45K per position |
| **Implementation complexity** | Low for the offset tracking, but the materialization = Option 1 | Moderate |

## 8. Comparison with Option 1

| Dimension | Option 1 (Crank) | Option 2 (Virtual Offset) |
|-----------|-------------------|---------------------------|
| **Feasibility** | ✅ Yes, with moderate effort | ❌ Pure virtual: impossible. Lazy variant: degrades to Option 1 |
| **Shape preservation** | ✅ Perfect | ❌ No shift actually happens until materialized |
| **Swap compatibility** | ✅ Swaps read physical bins normally | ❌ Swaps can't see virtual positions |
| **Shared bin handling** | ⚠️ Requires per-position share tracking | ❌ Fundamentally broken with shared bins |
| **Fee accounting** | ⚠️ Must settle before shift | ❌ Irreconcilable with virtual positions |
| **Latency** | Crank delay (seconds to minutes) | Infinite until interaction |
| **Complexity** | Moderate | High (for no benefit) |
| **Oscillation handling** | ✅ Net shifts batch naturally | ✅ Only advantage — offset batches trivially |

## 9. What About Other DLMMs?

Neither Meteora (DLMM) nor Orca (CLMM) use virtual offset approaches. The reason is the same: concentrated liquidity AMMs store liquidity at price points (ticks/bins) and swaps traverse those price points. Any "virtual" repositioning must eventually become physical, or swaps can't find the liquidity.

Uniswap V3's approach to "following price" is simply: the LP withdraws and redeposits (or uses an external vault like Arrakis/Gamma to do it). There is no virtual trick.

## 10. Verdict

**Option 2 is not viable.** The core idea — that positions can virtually shift without physical bin changes — is incompatible with how DLMM swaps work. Swaps consume physical liquidity from bins; they cannot resolve per-position virtual offsets.

The only salvageable variant (lazy physical move on interaction) degrades to a worse version of Option 1: same complexity for physically moving liquidity, but with the additional downside that shifts only happen when the position owner interacts — making the feature unreliable.

**Recommendation:** Discard Option 2 and focus effort on Option 1 (crank model) or Option 3.

---

## Appendix: Could Future Solana Features Help?

- **Bigger compute budgets**: Even with 1M CU, loading all positions during swap is an account-count problem, not just compute
- **Account compression / ZK**: Doesn't help — swap needs real-time access to liquidity amounts
- **Lookup tables (ALTs)**: Help with account count in tx, but don't change the fundamental data model
- **SVM extensions (e.g., parallel execution)**: Irrelevant — the problem is logical, not performance

None of these change the conclusion. The architecture requires physical liquidity placement.
