# Distribution-Preserving Crank Shift — Architecture Spec

> **Status:** Draft  
> **Date:** 2026-02-24  
> **Author:** Architect Agent  
> **Audience:** Implementers building `crank_shift` and related migrations

---

## Table of Contents

1. [Overview](#1-overview)
2. [Position Struct Expansion](#2-position-struct-expansion)
3. [crank_shift Instruction Spec](#3-crank_shift-instruction-spec)
4. [Fee Settlement Ordering](#4-fee-settlement-ordering)
5. [Migration Path](#5-migration-path)
6. [Edge Cases](#6-edge-cases)
7. [Keeper Bot Design](#7-keeper-bot-design)
8. [New Error Codes](#8-new-error-codes)

---

## 1. Overview

### Problem

The current bin-shifting mechanism is embedded inside `swap.rs`: when the active bin crosses, `shift_liquidity_{x,y}` is moved from the old bin to the new bin. This has critical flaws:

1. **Position-level tracking is lost.** The swap moves bin-level `shift_liquidity` but never updates `position.liquidity_x/y` arrays. Positions become stale — their recorded per-bin liquidity diverges from the actual bin state.
2. **Distribution shape is destroyed.** An LP deposits a specific distribution (e.g., Gaussian centered on current price). Passive shifting collapses everything into a single bin over time.
3. **Fee accounting breaks.** Per-bin fee checkpoints in the position reference bins that no longer contain the position's liquidity, causing fee leakage or double-counting.

### Solution

Replace passive swap-embedded shifting with an explicit **`crank_shift`** instruction that:

- Reads the position's original deposit distribution (`distribution_weights`)
- Computes drift between current `pool.active_bin_id` and the position's `center_bin_id`
- Removes all liquidity from current bins
- Re-deposits using `distribution_weights` centered on the new active bin
- Properly settles fees before any liquidity movement
- Updates all position accounting atomically

---

## 2. Position Struct Expansion

### Current Layout (3168 bytes)

```
Offset    0: owner              (32 bytes)  Pubkey
Offset   32: pool               (32 bytes)  Pubkey
Offset   64: lower_bin_id       (4 bytes)   i32
Offset   68: upper_bin_id       (4 bytes)   i32
Offset   72: liquidity_x        (512 bytes) [u64; 64]
Offset  584: liquidity_y        (512 bytes) [u64; 64]
Offset 1096: fee_checkpoint_x   (1024 bytes) [u128; 64]
Offset 2120: fee_checkpoint_y   (1024 bytes) [u128; 64]
Offset 3144: fees_owed_x        (8 bytes)   u64
Offset 3152: fees_owed_y        (8 bytes)   u64
Offset 3160: bump               (1 byte)    u8
Offset 3161: shift_mode         (1 byte)    u8
Offset 3162: _padding           (6 bytes)
Total: 3168 bytes
```

### New Fields (appended after `_padding`)

```rust
/// Proportional share claims per bin. When crank_shift runs, these are
/// recomputed after redistribution. Used by remove_liquidity to determine
/// the LP's proportion of each bin's total liquidity.
pub shares_per_bin: [u64; 64],       // 512 bytes, offset 3168

/// Original deposit distribution in basis points (bps).
/// Index 0 = leftmost bin relative to center, index 63 = rightmost.
/// Sum of all non-zero entries MUST equal 10_000.
/// Set once on deposit (or migration). Immutable until position is closed.
pub distribution_weights: [u16; 64], // 128 bytes, offset 3680

/// The bin ID that the distribution is centered on. Used to compute
/// drift: drift = pool.active_bin_id - center_bin_id.
/// Updated by crank_shift after each successful redistribution.
pub center_bin_id: i32,              // 4 bytes, offset 3808

/// Reserved alignment padding.
pub _crank_padding: [u8; 4],         // 4 bytes, offset 3812

// Total new: 512 + 128 + 4 + 4 = 648 bytes
// New total: 3168 + 648 = 3816 bytes
```

### Layout Verification

```
Offset 3168: shares_per_bin       (512 bytes) [u64; 64]  — 8-aligned ✓
Offset 3680: distribution_weights (128 bytes) [u16; 64]  — 2-aligned ✓
Offset 3808: center_bin_id        (4 bytes)   i32        — 4-aligned ✓
Offset 3812: _crank_padding       (4 bytes)   [u8; 4]
Offset 3816: END                                          — 8-aligned ✓
```

### Field Semantics

#### `shares_per_bin: [u64; 64]`

- Tracks this position's share of each bin's `total_shares`.
- On `add_liquidity`, shares minted = `amount_x + amount_y` (matches current logic where `total_shares += amount_x + amount_y`).
- On `crank_shift`, shares are burned from old bins and minted into new bins.
- On `remove_liquidity`, shares determine proportional withdrawal:
  ```
  withdraw_x = bin.liquidity_x * position.shares_per_bin[i] / bin.total_shares
  withdraw_y = bin.liquidity_y * position.shares_per_bin[i] / bin.total_shares
  ```

#### `distribution_weights: [u16; 64]`

- Encodes the LP's desired liquidity shape as basis points per bin slot.
- Index `i` maps to bin `center_bin_id + i - width/2` (or more precisely, uses `lower_bin_id + i` after shift).
- Sum of all non-zero entries must equal exactly `10_000`.
- Example: uniform across 10 bins → each bin gets `1000` bps. Gaussian peaked at center → center bin gets more bps.
- Set during `add_liquidity` (new positions) or `migrate_position_v2` (existing positions).
- **Immutable after creation** — changing distribution requires close + reopen.

#### `center_bin_id: i32`

- Initially set to `pool.active_bin_id` at deposit time.
- Updated to `pool.active_bin_id` after each successful `crank_shift`.
- Drift = `pool.active_bin_id - position.center_bin_id`. Positive drift = price moved right, negative = left.

---

## 3. crank_shift Instruction Spec

### Accounts

| # | Account | Mutable | Signer | Description |
|---|---------|---------|--------|-------------|
| 0 | `pool` | ✗ | ✗ | Pool state (read `active_bin_id`, shift config) |
| 1 | `position` | ✓ | ✗ | The position to shift |
| 2 | `bin_array_src` | ✓ | ✗ | BinArray containing current position bins |
| 3 | `bin_array_dst` | ✓ | ✗ | BinArray for shifted bins (may equal `bin_array_src`) |
| 4 | `tick_map` | ✓ | ✗ | TickMap for active-bit updates |
| 5 | `cranker` | ✗ | ✓ | Anyone can crank (permissionless) |

**Note:** `pool` is read-only. `last_shift_slot` is NOT updated by `crank_shift` — it's per-pool global and only relevant for swap-embedded shifting (which is being removed). Instead, add `last_crank_slot: u64` to Position (use 4 bytes from `_crank_padding` and add 4 more, or use `_reserved` in pool). See [Constraints](#constraints) below for cooldown design.

**Revised pool field:** Add `crank_cooldown_slots: u64` to `PoolState._reserved` (40 bytes available, use 8).

### Instruction Args

```rust
pub struct CrankShiftArgs {
    // None required — drift is computed on-chain from pool.active_bin_id vs position.center_bin_id
}
```

No args needed. Everything is derived on-chain.

### Logic Pseudocode

```rust
fn crank_shift(ctx: Context<CrankShift>) -> Result<()> {
    let pool = ctx.accounts.pool.load()?;
    let mut position = ctx.accounts.position.load_mut()?;
    let mut bin_array_src = ctx.accounts.bin_array_src.load_mut()?;
    let mut bin_array_dst = ctx.accounts.bin_array_dst.load_mut()?;
    let mut tick_map = ctx.accounts.tick_map.load_mut()?;

    // ── 1. Validate ──
    require!(pool.is_paused == 0, MnmError::PoolPaused);
    require!(pool.shift_enabled != 0, MnmError::ShiftNotEnabled);
    require!(position.shift_mode != 0, MnmError::InvalidShiftMode);

    // ── 2. Compute drift ──
    let drift = pool.active_bin_id - position.center_bin_id;
    if drift == 0 {
        return Ok(()); // No-op
    }

    // Direction check: shift_mode 1=right only, 2=left only, 3=both
    match position.shift_mode {
        1 => require!(drift > 0, MnmError::InvalidShiftMode), // right only
        2 => require!(drift < 0, MnmError::InvalidShiftMode), // left only
        3 => {},                                                // both directions
        _ => return err!(MnmError::InvalidShiftMode),
    }

    // Clamp drift to max_shift_bins
    let max_shift = pool.max_shift_bins as i32;
    let clamped_drift = drift.clamp(-max_shift, max_shift);

    // Cooldown check (per-position or per-pool)
    if pool.shift_cooldown_slots > 0 {
        let clock = Clock::get()?;
        require!(
            clock.slot >= pool.last_shift_slot.saturating_add(pool.shift_cooldown_slots),
            MnmError::ShiftCooldownActive
        );
    }

    // ── 3. Settle ALL pending fees ──
    // MUST happen before any liquidity is moved. See §4.
    let width = (position.upper_bin_id - position.lower_bin_id + 1) as usize;
    for i in 0..width.min(MAX_BINS_PER_POSITION) {
        let shares = position.shares_per_bin[i];
        if shares == 0 { continue; }

        let bin_id = position.lower_bin_id + i as i32;
        let inner = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;

        // Determine which bin_array to read from
        let bin_ref = if bin_id.div_euclid(BINS_PER_ARRAY as i32) == bin_array_src.index {
            &bin_array_src.bins[inner]
        } else {
            &bin_array_dst.bins[inner]
        };

        let fees_x = fee_math::compute_fees_owed(
            bin_ref.fee_growth_x,
            position.fee_checkpoint_x[i],
            shares,
        );
        let fees_y = fee_math::compute_fees_owed(
            bin_ref.fee_growth_y,
            position.fee_checkpoint_y[i],
            shares,
        );
        position.fees_owed_x = position.fees_owed_x.saturating_add(fees_x);
        position.fees_owed_y = position.fees_owed_y.saturating_add(fees_y);
    }

    // ── 4. Remove all liquidity from current bins ──
    let mut total_liquidity_x: u64 = 0;
    let mut total_liquidity_y: u64 = 0;

    for i in 0..width.min(MAX_BINS_PER_POSITION) {
        let shares = position.shares_per_bin[i];
        if shares == 0 { continue; }

        let bin_id = position.lower_bin_id + i as i32;
        let inner = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;
        let bin = &mut bin_array_src.bins[inner]; // must be in src array

        // Compute proportional withdrawal
        let withdraw_x = if bin.total_shares > 0 {
            (bin.liquidity_x as u128 * shares as u128 / bin.total_shares as u128) as u64
        } else { 0 };
        let withdraw_y = if bin.total_shares > 0 {
            (bin.liquidity_y as u128 * shares as u128 / bin.total_shares as u128) as u64
        } else { 0 };

        // Remove from bin
        bin.liquidity_x = bin.liquidity_x.saturating_sub(withdraw_x);
        bin.liquidity_y = bin.liquidity_y.saturating_sub(withdraw_y);
        bin.shift_liquidity_x = bin.shift_liquidity_x.saturating_sub(withdraw_x);
        bin.shift_liquidity_y = bin.shift_liquidity_y.saturating_sub(withdraw_y);
        bin.total_shares = bin.total_shares.saturating_sub(shares);

        // Clear active bits if bin empty
        if bin.liquidity_x == 0 && bin.liquidity_y == 0 {
            bitmap::clear_bit_u64(&mut bin_array_src.active_bins, inner as u32);
            let bit_index = bin_id.rem_euclid(896) as u32;
            bitmap::clear_bit(&mut tick_map.bitmap, bit_index);
        }

        total_liquidity_x += withdraw_x;
        total_liquidity_y += withdraw_y;

        // Clear position slot
        position.liquidity_x[i] = 0;
        position.liquidity_y[i] = 0;
        position.shares_per_bin[i] = 0;
        position.fee_checkpoint_x[i] = 0;
        position.fee_checkpoint_y[i] = 0;
    }

    // ── 5. Redeposit using distribution_weights at new center ──
    let new_center = position.center_bin_id + clamped_drift;
    let total_value = total_liquidity_x.saturating_add(total_liquidity_y);

    // Determine new bin range
    // Find the used weight range (first and last non-zero weight)
    let first_weight_idx = position.distribution_weights.iter()
        .position(|&w| w > 0).unwrap_or(0);
    let last_weight_idx = position.distribution_weights.iter()
        .rposition(|&w| w > 0).unwrap_or(0);
    let weight_center = MAX_BINS_PER_POSITION / 2; // index 32 is center

    let new_lower = new_center + (first_weight_idx as i32 - weight_center as i32);
    let new_upper = new_center + (last_weight_idx as i32 - weight_center as i32);

    // Validate destination bins are in bin_array_dst
    let dst_array_lo = new_lower.div_euclid(BINS_PER_ARRAY as i32);
    let dst_array_hi = new_upper.div_euclid(BINS_PER_ARRAY as i32);
    require!(
        dst_array_lo == bin_array_dst.index && dst_array_hi == bin_array_dst.index,
        MnmError::InvalidBinArray
    );

    // Redistribute liquidity according to weights
    // Each bin gets: total_value * weight[i] / 10_000
    // Split into X and Y based on bin position relative to active_bin_id:
    //   - bins < active_bin_id: 100% token Y
    //   - bins > active_bin_id: 100% token X
    //   - bin == active_bin_id: proportional split based on current active bin composition
    let mut deposited_x: u64 = 0;
    let mut deposited_y: u64 = 0;

    position.lower_bin_id = new_lower;
    position.upper_bin_id = new_upper;

    for i in 0..MAX_BINS_PER_POSITION {
        let weight = position.distribution_weights[i];
        if weight == 0 { continue; }

        let bin_id = new_center + (i as i32 - weight_center as i32);
        let pos_idx = (bin_id - new_lower) as usize;
        if pos_idx >= MAX_BINS_PER_POSITION { continue; }

        let bin_value = (total_value as u128 * weight as u128 / 10_000u128) as u64;

        // X/Y split based on position relative to active bin
        let (add_x, add_y) = if bin_id > pool.active_bin_id {
            (bin_value, 0u64)
        } else if bin_id < pool.active_bin_id {
            (0u64, bin_value)
        } else {
            // Active bin: split proportionally to existing composition
            // Use 50/50 if no existing liquidity
            let inner = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;
            let dst_bin = &bin_array_dst.bins[inner];
            let existing_total = dst_bin.liquidity_x.saturating_add(dst_bin.liquidity_y);
            if existing_total > 0 {
                let x_share = (bin_value as u128 * dst_bin.liquidity_x as u128
                    / existing_total as u128) as u64;
                (x_share, bin_value.saturating_sub(x_share))
            } else {
                (bin_value / 2, bin_value - bin_value / 2)
            }
        };

        // Add to destination bin
        let inner = bin_id.rem_euclid(BINS_PER_ARRAY as i32) as usize;
        let dst_bin = &mut bin_array_dst.bins[inner];

        let shares = add_x.saturating_add(add_y);
        dst_bin.liquidity_x = dst_bin.liquidity_x.checked_add(add_x)
            .ok_or(MnmError::MathOverflow)?;
        dst_bin.liquidity_y = dst_bin.liquidity_y.checked_add(add_y)
            .ok_or(MnmError::MathOverflow)?;
        dst_bin.shift_liquidity_x = dst_bin.shift_liquidity_x.saturating_add(add_x);
        dst_bin.shift_liquidity_y = dst_bin.shift_liquidity_y.saturating_add(add_y);
        dst_bin.total_shares = dst_bin.total_shares.checked_add(shares)
            .ok_or(MnmError::MathOverflow)?;

        // Set active bits
        bitmap::set_bit_u64(&mut bin_array_dst.active_bins, inner as u32);
        let bit_index = bin_id.rem_euclid(896) as u32;
        bitmap::set_bit(&mut tick_map.bitmap, bit_index);

        // Update position
        position.liquidity_x[pos_idx] = add_x;
        position.liquidity_y[pos_idx] = add_y;
        position.shares_per_bin[pos_idx] = shares;
        position.fee_checkpoint_x[pos_idx] = dst_bin.fee_growth_x;
        position.fee_checkpoint_y[pos_idx] = dst_bin.fee_growth_y;

        deposited_x += add_x;
        deposited_y += add_y;
    }

    // ── 6. Handle rounding dust ──
    // Due to integer division, deposited may be slightly less than withdrawn.
    // Dust (withdrawn - deposited) stays in the pool as implicit donation.
    // This is safe: at most 63 lamports per token per shift (~0 value).

    // ── 7. Update position state ──
    position.center_bin_id = new_center;

    // ── 8. Emit event ──
    emit!(CrankShifted {
        pool: pool.key(),
        position: ctx.accounts.position.key(),
        cranker: ctx.accounts.cranker.key(),
        old_center: position.center_bin_id - clamped_drift, // pre-shift
        new_center,
        drift: clamped_drift,
        liquidity_moved_x: total_liquidity_x,
        liquidity_moved_y: total_liquidity_y,
    });

    Ok(())
}
```

### CU Analysis

| Operation | Estimated CU | Count (10-bin position) | Subtotal |
|-----------|-------------|------------------------|----------|
| Account deserialization | ~2,000 | 6 accounts | 12,000 |
| Fee settlement per bin | ~800 | 10 | 8,000 |
| Remove from bin (read/write) | ~600 | 10 | 6,000 |
| Bitmap clear | ~200 | 10 | 2,000 |
| Deposit to new bin (read/write) | ~600 | 10 | 6,000 |
| Bitmap set | ~200 | 10 | 2,000 |
| Weight multiplication per bin | ~100 | 10 | 1,000 |
| Event emit | ~3,000 | 1 | 3,000 |
| Overhead (sysvars, etc.) | ~5,000 | 1 | 5,000 |
| **Total** | | | **~45,000** |

For max 64-bin positions: ~200K CU. Well within the 1.4M transaction limit.

### Constraints

1. **Shift mode:** `position.shift_mode` must be 1, 2, or 3. Mode 0 (static) positions are never cranked.
2. **Direction:** If `shift_mode == 1` (right-only), reject if `drift < 0`. If `shift_mode == 2` (left-only), reject if `drift > 0`.
3. **Max shift:** Drift is clamped to `±pool.max_shift_bins`. If price moved 100 bins but max is 4, only shift 4 bins per crank. Keeper calls again next slot.
4. **Cooldown:** Enforce `pool.shift_cooldown_slots` between crank operations on the same position. Use `last_shift_slot` on pool (or add per-position `last_crank_slot` if per-position cooldown is desired).
5. **Pool pause:** Reject if `pool.is_paused != 0`.
6. **Shift enabled:** Reject if `pool.shift_enabled == 0`.

---

## 4. Fee Settlement Ordering

### Why Fees MUST Be Settled Before Shifting

Fee accounting in MnM uses per-bin fee growth accumulators (`bin.fee_growth_x/y`) and per-bin checkpoints in the position (`position.fee_checkpoint_x/y`). Fees owed are computed as:

```
fees = (bin.fee_growth - position.fee_checkpoint) * position_shares / 2^64
```

If liquidity is moved before settling:

1. **Lost fees from source bins.** The position's checkpoint references `bin_src.fee_growth`. After removing shares, the position loses its claim on fees accumulated since the last checkpoint. Those fees become unclaimable — effectively stolen by remaining LPs in the bin.

2. **Phantom fees in destination bins.** The position's checkpoint is set to `bin_dst.fee_growth` at deposit time. If `bin_dst` already has high `fee_growth` from prior activity, the position's new checkpoint starts at that high value, which is correct. But if settlement is skipped, the OLD checkpoint from the source bin (lower value) could be used against the DESTINATION bin's fee_growth, yielding phantom fees.

### Exact Sequence

```
1. For each bin i where position.shares_per_bin[i] > 0:
   a. Read bin.fee_growth_x, bin.fee_growth_y from the source bin_array
   b. Compute: fees_x = compute_fees_owed(bin.fee_growth_x, position.fee_checkpoint_x[i], shares)
   c. Compute: fees_y = compute_fees_owed(bin.fee_growth_y, position.fee_checkpoint_y[i], shares)
   d. Accumulate: position.fees_owed_x += fees_x
   e. Accumulate: position.fees_owed_y += fees_y

2. Remove all liquidity (step 4 in pseudocode above)
   - Position liquidity arrays, shares, checkpoints all zeroed

3. Redeposit at new bins (step 5 in pseudocode above)
   - New checkpoints set to destination bin's current fee_growth
   - New shares minted based on deposited amounts

4. LP can claim fees_owed_x/y via existing claim_fees instruction at any time
```

This ordering guarantees:
- All earned fees are captured in `fees_owed` before shares are burned
- New checkpoints start fresh at destination bins — no phantom fees possible
- The LP doesn't need to claim before cranking; fees accumulate in `fees_owed`

---

## 5. Migration Path

### Overview

Existing positions are 3168 bytes. New positions are 3816 bytes (648 bytes larger). Two migration options:

### Option A: `migrate_position_v2` with `realloc` (Recommended)

```rust
#[derive(Accounts)]
pub struct MigratePositionV2<'info> {
    #[account(
        mut,
        has_one = owner,
        realloc = 3816 + 8, // +8 for discriminator
        realloc::payer = owner,
        realloc::zero = true, // zero-init new bytes
    )]
    pub position: AccountLoader<'info, Position>,

    #[account(mut)]
    pub owner: Signer<'info>,

    /// Bin array for reading current liquidity state (to compute weights)
    pub bin_array: AccountLoader<'info, BinArray>,

    pub system_program: Program<'info, System>,
}
```

**Logic:**

1. Verify account is old size (3168 + 8 discriminator = 3176).
2. `realloc` to 3824 bytes (3816 + 8 discriminator).
3. Compute `distribution_weights` from current liquidity (see below).
4. Set `center_bin_id = pool.active_bin_id` (or midpoint of current range).
5. Compute `shares_per_bin` from current `liquidity_x[i] + liquidity_y[i]`.
6. Cost: ~0.0045 SOL additional rent (648 bytes × 6960 lamports/byte).

**Computing `distribution_weights` from current state:**

```rust
// Step 1: Calculate total value across all bins
let mut total_value: u64 = 0;
for i in 0..width {
    total_value += position.liquidity_x[i] + position.liquidity_y[i];
}

// Step 2: Compute weights in bps
let mut weights = [0u16; 64];
let mut weight_sum: u16 = 0;
let center_offset = (position.lower_bin_id + position.upper_bin_id) / 2;
let weight_center = MAX_BINS_PER_POSITION / 2; // 32

for i in 0..width {
    let bin_value = position.liquidity_x[i] + position.liquidity_y[i];
    if bin_value == 0 { continue; }

    // Map position index to weight index (centered at 32)
    let bin_id = position.lower_bin_id + i as i32;
    let weight_idx = (bin_id - center_offset + weight_center as i32) as usize;
    if weight_idx >= 64 { continue; }

    let w = (bin_value as u128 * 10_000 / total_value as u128) as u16;
    weights[weight_idx] = w;
    weight_sum += w;
}

// Step 3: Fix rounding — adjust largest weight to make sum exactly 10000
if weight_sum != 10_000 && weight_sum > 0 {
    let max_idx = weights.iter().enumerate()
        .max_by_key(|(_, &w)| w).unwrap().0;
    weights[max_idx] = weights[max_idx]
        .wrapping_add(10_000u16.wrapping_sub(weight_sum));
}
```

### Option B: Close + Reopen

LP calls `remove_liquidity` → `close_position` → `create_position` (new size) → `add_liquidity`.

**Pros:** No migration code, uses existing instructions.  
**Cons:** LP must have capital available during transition, two transactions, loses position PDA (new seeds).

### Recommendation

**Use Option A** for seamless migration. The `realloc` approach preserves the PDA, requires no capital movement, and can be batched by the keeper bot.

### Backward Compatibility

- New code checks `position` account size to determine version.
- If account is 3176 bytes (old), `crank_shift` returns `MnmError::InvalidAccountSize` — position must be migrated first.
- `add_liquidity`, `remove_liquidity` work on both sizes. For old positions, `shares_per_bin` is not used; the existing `liquidity_x/y` arrays continue to work as before.

---

## 6. Edge Cases

### 6.1 Position Spanning Multiple BinArrays

A position can span up to 64 bins. A BinArray holds 64 bins. If the position's bin range crosses a BinArray boundary after shifting:

**Problem:** `crank_shift` needs two mutable BinArray accounts (src and dst), but after shift, the NEW range might span TWO BinArrays.

**Solution:** Enforce that a single `crank_shift` call only handles bins within one source and one destination BinArray. If the shifted range spans two destination arrays:

1. **Clamp the shift** so destination stays within one array. The keeper calls again with the second array.
2. **Or require two crank calls** — one per destination array — each shifting a subset of bins.

**Implementation:** Validate that ALL destination bins (`new_lower` through `new_upper`) map to `bin_array_dst.index`. If not, return `MnmError::InvalidBinArray`. The keeper must pass the correct destination array or reduce drift.

### 6.2 Rounding in Weight Computation (BPS Precision)

- Weights are `u16` with max value 10,000. This gives 0.01% precision per bin.
- For a 64-bin uniform distribution, each bin gets 156 bps (= 1.56%), with 4 bps residual (156 × 64 = 9984, need 10000). The largest bin absorbs the 16 bps delta.
- For concentrated positions (e.g., 2 bins), precision is excellent: 5000 bps each.
- Worst case: position with 63+ bins of tiny liquidity. Some bins may round to 0 bps and lose their allocation. **Mitigation:** During migration, ensure any bin with non-zero liquidity gets at least 1 bps. Reduce the largest bin by the deficit.

### 6.3 Destination BinArray Not Initialized

If price moved significantly and the target bins are in a BinArray that doesn't exist yet:

**Solution:** The keeper (or self-shifting LP) must call `initialize_bin_array` for the destination array index BEFORE calling `crank_shift`. The `crank_shift` instruction itself does NOT initialize BinArrays (to keep CU predictable and avoid rent-payer complexity).

**Keeper flow:**
1. Compute target BinArray index for shifted range.
2. Check if account exists (via `getAccountInfo`).
3. If not, send `initialize_bin_array` instruction first (can be in same transaction).
4. Then send `crank_shift`.

### 6.4 Max Drift (Price Moved 100+ Bins)

If `|drift| > max_shift_bins`, the shift is clamped to `max_shift_bins` per crank call. Example with `max_shift_bins = 4`:

- Price moves 100 bins right.
- First crank: shifts 4 bins right. Position now 96 bins behind.
- Second crank: shifts 4 more. Position now 92 bins behind.
- Requires 25 crank calls to fully catch up.

**Implications:**
- During catch-up, the position's distribution is partially correct — centered closer to current price with each crank but still offset.
- LP earns fees only on bins that overlap with the active trading range.
- Keeper should prioritize positions with the largest drift.

**Alternative (future optimization):** Allow `max_shift_bins` to be higher for `crank_shift` than for swap-embedded shifting (since CU is budgeted differently). Could use a separate `max_crank_shift_bins` pool parameter.

### 6.5 Zero-Liquidity Position

If all bins in the position have zero liquidity (LP already withdrew), `crank_shift` is a no-op (no shares to move). The iteration loop skips all bins.

### 6.6 Concurrent Cranking

Two crankers submit `crank_shift` for the same position in the same slot. Solana's runtime serializes writes to the same account, so only one succeeds. The second will either:
- See `drift == 0` (if first already shifted) → no-op
- See reduced drift → shifts the remainder

No risk of double-shifting.

### 6.7 Token Value Change During Shift

The shift removes X+Y tokens from old bins and redeposits them. Between removal and deposit (same transaction, atomic), no external state changes. The total token value in the pool vaults does NOT change — `crank_shift` moves liquidity between bins but doesn't transfer tokens in or out.

---

## 7. Keeper Bot Design

### Architecture

```
┌─────────────┐     ┌──────────────┐     ┌─────────────┐
│  Solana RPC  │◄────│  Keeper Bot   │────►│  Jito Block  │
│  (getProg-   │     │  (TypeScript) │     │  Engine      │
│   Accounts)  │     └──────────────┘     └─────────────┘
└─────────────┘
```

### Poll Strategy

1. **Trigger:** Subscribe to pool account changes via WebSocket (`onAccountChange` on pool). When `active_bin_id` changes, trigger a scan.
2. **Scan:** `getProgramAccounts` with filters:
   - `offset 32` = pool pubkey (position.pool)
   - `offset 3161` != 0 (shift_mode is non-zero)
3. **Filter:** For each position, compute `drift = pool.active_bin_id - position.center_bin_id`. Skip if `drift == 0`.
4. **Prioritize:** Sort by `|drift|` descending (largest drift first).

### Poll Frequency

- **Active markets:** Every slot (~400ms) via WebSocket subscription on pool account.
- **Quiet markets:** Fall back to polling every 10 seconds if no activity.
- **Cooldown-aware:** After cranking, skip that position for `shift_cooldown_slots` slots.

### Batching Strategy

Multiple `crank_shift` instructions can be packed into a single transaction if they touch different BinArrays:

```
Transaction {
  ix[0]: crank_shift(position_A, bin_array_1, bin_array_2)
  ix[1]: crank_shift(position_B, bin_array_3, bin_array_4)
  ix[2]: crank_shift(position_C, bin_array_1, bin_array_1) // same src+dst OK if no overlap with ix[0]
}
```

**Constraint:** If two crank_shift instructions write to the same BinArray, they must be in separate transactions (Solana write-lock contention). Group by BinArray to maximize packing.

**Estimated throughput:** ~8 crank_shift instructions per transaction (at ~45K CU each, total ~360K CU, well under 1.4M limit).

### Jito Bundle Format

```typescript
const bundle = [
  {
    // Transaction 1: crank shifts for positions in BinArray group A
    instructions: [crankShiftIx1, crankShiftIx2, crankShiftIx3],
    tip: tipIx, // Jito tip (last instruction)
  },
  {
    // Transaction 2: crank shifts for positions in BinArray group B  
    instructions: [crankShiftIx4, crankShiftIx5],
    // No tip needed — tip in tx1 covers the bundle
  }
];

await jitoClient.sendBundle(bundle);
```

**Tip strategy:** 1000-5000 lamports per bundle (adjust based on priority fee market). No MEV extraction — cranking is a public good.

### Funding

The cranker pays transaction fees (~5000 lamports per tx). Options:
1. **Protocol-funded:** Dedicated wallet topped up from protocol fees.
2. **Tip jar:** LP tips accumulate in a PDA; cranker claims periodically.
3. **Self-sustaining:** Cranker earns a small fee per shift (add `crank_fee_lamports` to pool config, paid from position's next fee claim).

### Self-Shift Fallback

Any user can call `crank_shift` on any position (it's permissionless). If the keeper bot is down:

1. LP calls `crank_shift` directly, signing as `cranker`.
2. Frontend provides a "Shift Now" button that builds and sends the transaction.
3. No special permissions needed — the instruction only requires `cranker` as a signer to pay tx fees.

### Monitoring

- Track `CrankShifted` events via Geyser/logs subscription.
- Alert if any position has `|drift| > 10` for more than 5 minutes (keeper may be down).
- Dashboard showing: positions pending shift, average drift, keeper uptime, CU usage.

---

## 8. New Error Codes

Add to `MnmError` enum:

```rust
/// The position must be migrated to v2 before cranking.
#[msg("Position must be migrated to v2 layout")]
PositionNotMigrated,

/// The destination bin array does not cover the shifted range.
#[msg("Destination bin array does not cover shifted range")]
DestinationArrayMismatch,

/// Distribution weights do not sum to 10000 bps.
#[msg("Distribution weights must sum to 10000")]
InvalidDistributionWeights,

/// Cannot shift in this direction (shift_mode restricts it).
#[msg("Shift direction not allowed by position shift_mode")]
ShiftDirectionNotAllowed,
```

---

## Appendix A: Event Definitions

```rust
#[event]
pub struct CrankShifted {
    pub pool: Pubkey,
    pub position: Pubkey,
    pub cranker: Pubkey,
    pub old_center: i32,
    pub new_center: i32,
    pub drift: i32,
    pub liquidity_moved_x: u64,
    pub liquidity_moved_y: u64,
}

#[event]
pub struct PositionMigrated {
    pub position: Pubkey,
    pub owner: Pubkey,
    pub old_size: u32,
    pub new_size: u32,
    pub center_bin_id: i32,
}
```

## Appendix B: Swap.rs Changes

After `crank_shift` is implemented, remove the passive shift block from `swap.rs` (the ~40 lines inside the `if !cooldown_active` block that moves `shift_liquidity` between bins on crossing). The `shift_liquidity_x/y` fields on `Bin` are still used — they track which liquidity is shift-eligible — but movement is now exclusively via `crank_shift`.

## Appendix C: add_liquidity Changes

When creating a new position (v2 size), `add_liquidity` must also:

1. Compute and store `distribution_weights` from the `LiquidityParam` amounts.
2. Set `center_bin_id` to the midpoint of the deposited range (or `pool.active_bin_id`).
3. Set `shares_per_bin[i]` for each deposited bin.

This can be a separate `add_liquidity_v2` instruction or detected by account size.
