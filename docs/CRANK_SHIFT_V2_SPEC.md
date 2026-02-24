# Crank Shift V2 — Architecture Spec

## Overview
Fix the crank_shift instruction to handle cross-array boundaries, multi-bin shifts,
and clean frontend integration. No manual buttons — all shifting is automatic via keepers.

## Changes Required

### 1. On-Chain: `crank_shift.rs`

**Cross-Array Support:**
- Primary `bin_array` account = source (where position currently is)
- If shift crosses array boundary, destination bin_array passed via `remaining_accounts[0]`
- Validation: destination array must have `has_one = pool` equivalent (check pool field matches)
- Both arrays are `mut` (source bins cleared, destination bins filled)

**Multi-Bin Shift:**
- Replace hardcoded `clamp(-1, 1)` with `clamp(-max_shift, max_shift)`
- `max_shift` = `pool.max_shift_bins` (already exists in pool state, currently unused properly)
- Default max_shift = 10 (configurable per pool by authority)
- Single crank can shift up to max_shift bins in one call

**Key Algorithm Change:**
```
let drift = pool.active_bin_id - position.center_bin_id;
if drift == 0 { return Ok(()); }

// Direction filter
if position.shift_mode == 1 && drift < 0 { return Ok(()); } // right only
if position.shift_mode == 2 && drift > 0 { return Ok(()); } // left only

let max_shift = pool.max_shift_bins.max(1) as i32;
let clamped_drift = drift.clamp(-max_shift, max_shift);
```

**Cross-Array Logic:**
```
// Determine if we need two arrays
let new_lower = new_center + (first_weight_idx as i32 - weight_center as i32);
let new_upper = new_center + (last_weight_idx as i32 - weight_center as i32);

let src_array_idx = old_lower.div_euclid(BINS_PER_ARRAY as i32);
let dst_lo_idx = new_lower.div_euclid(BINS_PER_ARRAY as i32);
let dst_hi_idx = new_upper.div_euclid(BINS_PER_ARRAY as i32);

let needs_cross_array = dst_lo_idx != src_array_idx || dst_hi_idx != src_array_idx;

if needs_cross_array {
    // Load destination array from remaining_accounts[0]
    // Validate it belongs to the correct pool
    // Use appropriate array for each bin based on bin_id.div_euclid(64)
}
```

**Position PDA Boundary:**
- Position PDA is seeded by original lower_bin_id — this is IMMUTABLE
- crank_shift updates `position.lower_bin_id` and `position.upper_bin_id` in account data
- The PDA address doesn't change — it's just a unique identifier
- This means position can travel indefinitely as long as bin_arrays exist
- **No migration needed** — the PDA seed is just an address derivation, not a constraint on bin range

### 2. SDK: `client.ts`

Update `crankShift()` method:
```typescript
async crankShift(
  pool: PublicKey,
  positionAddress: PublicKey,  // pass directly, don't derive
  binArrayIndex: number,       // source array
  tokenMintY: PublicKey,
  crankerTokenY: PublicKey,
  destBinArrayIndex?: number,  // optional, for cross-array
  txOptions?: TxOptions
): Promise<string>
```

If `destBinArrayIndex` differs from `binArrayIndex`, pass destination array in `remainingAccounts`.

### 3. Keeper: `crank/keeper.ts`

**Multi-bin awareness:**
- Read `pool.max_shift_bins` to know how far one crank goes
- Calculate: `cranks_needed = ceil(abs(drift) / max_shift_bins)`
- For large drifts, loop multiple crank instructions in one TX

**Cross-array detection:**
- After computing new position range, check if it crosses array boundary
- If so, pass both arrays in the instruction

**Batch optimization:**
- Group positions by their source bin_array (avoids loading many arrays)
- Pack multiple crank_shift instructions per TX (up to CU limit ~1.4M)
- Each crank ~50-80K CU (10-bin shift). Fit ~15 cranks per TX.

### 4. Frontend

**NO crank shift button anywhere.** Remove CrankShiftButton.tsx entirely.

**PositionCard updates:**
- Show drift indicator (already exists): "Shift pending: +3 bins" with color coding
- Show "Auto-shifting enabled" badge for shift_mode != 0
- Show "Keeper will shift automatically" tooltip

**Charts:**
- PositionBinChart should show the CURRENT bin range (from on-chain data), not the original
- If position has shifted, show the actual distribution across current bins
- Active bin indicator should be accurate relative to position's current center

**Pool page:**
- Show aggregate shift stats: "X positions auto-shifting, Y bins of drift"
- No manual controls needed

### 5. Tests

Tests must cover:
- Same-array shift (basic case, already tested)
- Cross-array shift (position at bin 62, shift right to bin 65+)
- Multi-bin shift (drift of 5, max_shift=10 → shifts 5 in one crank)
- Multi-bin shift clamped (drift of 15, max_shift=10 → shifts 10)
- Direction filtering (shift_mode=1 right only, drift is negative → no-op)
- Full boundary traversal (position travels from one array to next over multiple cranks)
- Low-decimal token handling (verify rounding doesn't exceed acceptable threshold)

## File Map

| File | Changes |
|------|---------|
| `programs/mnm-amm/src/instructions/crank_shift.rs` | Cross-array + multi-bin |
| `sdk/src/client.ts` | Updated method signature |
| `sdk/src/idl.ts` | Regenerated after build |
| `crank/keeper.ts` | Multi-bin + cross-array + batching |
| `app/src/components/position/PositionCard.tsx` | Remove CrankShiftButton, clean drift display |
| `app/src/components/position/CrankShiftButton.tsx` | DELETE |
| `app/src/components/position/PositionBinChart.tsx` | Show current bins, not original |
| `tests/crank-shift.test.ts` | New cross-array and multi-bin tests |

## Invariants (MUST hold after every crank_shift)

1. `deposited_x <= total_liquidity_x` (token conservation)
2. `deposited_y <= total_liquidity_y` (token conservation)
3. `position.center_bin_id` moves toward `pool.active_bin_id`
4. All destination bins are in provided bin_array(s)
5. Fee checkpoints are fresh (no double-counting)
6. Bitmap bits set for non-empty bins, cleared for empty bins
