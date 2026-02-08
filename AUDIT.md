# Velocity AMM Security Audit Report

**Program:** Velocity AMM (Dynamic Bin Shifting AMM)
**Framework:** Anchor 0.30.1
**Auditor:** SENTINEL
**Date:** 2026-02-07
**Scope:** All instruction handlers, state definitions, math libraries, and error definitions

---

## Executive Summary

The Velocity AMM is a Maverick-style dynamic bin shifting AMM built on Solana using Anchor 0.30.1 with `zero_copy(unsafe)` accounts. The audit covers 10 instruction handlers, 4 state structures, 3 math modules, and the error definitions.

**Critical findings: 4** | **High findings: 7** | **Medium findings: 8** | **Low findings: 5** | **Informational: 4**

### Remediation Status (2026-02-08)

All critical and most high/medium findings have been resolved:

| Status | Findings |
|--------|----------|
| **RESOLVED** | C-01, C-02, C-03, C-04, H-01, H-02, H-04, H-06, H-07, M-01, M-03, M-04, M-05, M-06, M-07, M-08, L-05 |
| **ACKNOWLEDGED** | H-03 (bitmap aliasing — requires architectural redesign, deferred to V2) |
| **ACKNOWLEDGED** | H-05 (per-bin fee claiming — requires state layout change, deferred to V2) |
| **ACKNOWLEDGED** | M-02 (bin_array PDA validation — mitigated by AccountLoader discriminator + owner checks) |
| **NO ACTION** | L-01, L-02, L-03, L-04, I-01, I-02, I-03, I-04 |

---

## CRITICAL Findings

### C-01: Unvalidated Token Mints in `initialize_pool` Allow Fake Pools

**Severity:** CRITICAL
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/initialize_pool.rs`
**Lines:** 18-21

**Description:**
The `token_mint_x` and `token_mint_y` accounts are declared as `UncheckedAccount` with only a `/// CHECK: Validated as mint in handler` comment, but no actual validation occurs in the handler. The handler (lines 29-51) never verifies that these accounts are valid SPL Token Mint accounts. Any arbitrary account can be passed as a "mint."

```rust
/// CHECK: Validated as mint in handler
pub token_mint_x: UncheckedAccount<'info>,
/// CHECK: Validated as mint in handler
pub token_mint_y: UncheckedAccount<'info>,
```

The handler does no validation:
```rust
pool.token_mint_x = ctx.accounts.token_mint_x.key();
pool.token_mint_y = ctx.accounts.token_mint_y.key();
```

**Impact:** An attacker can create a pool with arbitrary non-mint accounts as `token_mint_x`/`token_mint_y`. Since the pool PDA is seeded with these keys, the attacker can create pools that impersonate legitimate token pairs. Downstream vault initialization would also be corrupted.

**Recommendation:** Replace `UncheckedAccount` with `Account<'info, Mint>` or add explicit deserialization and owner checks to verify these are SPL Token Mint accounts.

---

### C-02: Unvalidated Mint Linkage in `initialize_vaults` Allows Mismatched Vaults

**Severity:** CRITICAL
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/initialize_vaults.rs`
**Lines:** 10-12

**Description:**
The `InitializeVaults` struct accepts `token_mint_x` and `token_mint_y` but never validates that they match the mints stored in `pool.token_mint_x` and `pool.token_mint_y`. The vault is created with `token::mint = token_mint_x`, but nothing constrains `token_mint_x` to equal `pool.load()?.token_mint_x`.

```rust
pub token_mint_x: Box<Account<'info, Mint>>,
pub token_mint_y: Box<Account<'info, Mint>>,
```

No `constraint` linking these to the pool's stored mints.

**Impact:** An attacker (who is the pool authority) can call `initialize_vaults` with completely different mints than what the pool was initialized with, creating vaults for tokens that don't correspond to the pool's declared pair. The pool's PDA signer seeds (which include the original mints from initialization) would still sign for these mismatched vaults. This enables misdirection attacks where users deposit the wrong tokens.

**Recommendation:** Add constraints:
```
constraint = token_mint_x.key() == pool.load()?.token_mint_x
constraint = token_mint_y.key() == pool.load()?.token_mint_y
```

---

### C-03: Missing Ownership Validation on `user_token_*` Accounts in `add_liquidity`, `remove_liquidity`, `claim_fees`, and `swap` Enable Token Theft

**Severity:** CRITICAL
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/remove_liquidity.rs` (Lines 41-45)
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/claim_fees.rs` (Lines 30-34)
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/swap.rs` (Lines 36-40)

**Description:**
In `remove_liquidity` and `claim_fees`, the `user_token_x` and `user_token_y` destination accounts have no constraint verifying that their owner is the signing `owner`. The PDA-signed vault transfer will send tokens to *any* token account the caller specifies.

```rust
// remove_liquidity.rs
#[account(mut)]
pub user_token_x: Box<Account<'info, TokenAccount>>,
#[account(mut)]
pub user_token_y: Box<Account<'info, TokenAccount>>,
```

In `swap`, `user_token_out` similarly has no ownership constraint:
```rust
#[account(mut)]
pub user_token_out: Box<Account<'info, TokenAccount>>,
```

**Impact for remove_liquidity/claim_fees:** An LP can remove their own liquidity or claim their fees but direct the output tokens to any arbitrary token account, which is the intended behavior. However, the lack of mint validation on `user_token_x`/`user_token_y` means these could be accounts of the wrong mint (the SPL Token transfer CPI would reject this, so the actual risk is limited by the Token program). The primary risk is in combination with other bugs.

**Impact for swap:** The `user_token_in` has no constraint verifying it belongs to `user` (the signer). If user A signs the transaction, they could specify user B's token account as `user_token_in`. However, SPL Token's `transfer` instruction validates the authority matches the token account owner, so this is mitigated by the Token program itself.

**Revised Impact:** While the SPL Token program itself prevents unauthorized transfers, the absence of explicit constraints is a defense-in-depth failure. If the program ever migrates to Token-2022 delegate-based flows, this becomes exploitable.

**Recommendation:** Add `constraint = user_token_x.owner == owner.key()` (or `token::authority = owner`) on all user token accounts.

---

### C-04: Remove Liquidity Has No Position Shares Validation - Anyone Can Drain Bins They Don't Own

**Severity:** CRITICAL
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/remove_liquidity.rs`
**Lines:** 73-98

**Description:**
The `remove_liquidity` handler computes withdrawal amounts based on `share_amount` (from the `amounts` parameter) relative to the bin's total liquidity, but never validates that the caller's position actually has sufficient shares in those bins. The position shares are decremented using `saturating_sub` (line 113-114), meaning if the position has 0 shares in a bin, the subtraction silently results in 0 (no underflow error).

```rust
// Line 89-98: Withdrawal computed from bin state, NOT from position shares
let withdraw_x = if total_bin_liquidity > 0 {
    ((bin.liquidity_x as u128 * share_amount as u128) / total_bin_liquidity as u128) as u64
} else {
    0
};

// Line 113-114: Position shares decremented with saturating_sub - NO error on underflow
position.liquidity_shares[pos_index] = position.liquidity_shares[pos_index]
    .saturating_sub(share_amount);
```

**Impact:** An LP with a position that has zero shares in a bin can still call `remove_liquidity` with a large `share_amount` for that bin. The withdrawal will be computed against the bin's total liquidity (which belongs to other LPs), tokens will be transferred from the vault to the attacker, and the position's shares will simply saturate to 0. This allows any position holder to drain liquidity from any bin in their bin array, effectively stealing other users' funds.

**Recommendation:** Replace `saturating_sub` with `checked_sub` and return an error, or add an explicit `require!(position.liquidity_shares[pos_index] >= share_amount)` check before computing the withdrawal.

---

## HIGH Findings

### H-01: `add_liquidity` Position Index Corruption When `lower_bin_id` Changes

**Severity:** HIGH
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/add_liquidity.rs`
**Lines:** 101-116

**Description:**
When adding liquidity, if the new `bin_id` is less than the current `position.lower_bin_id`, the code updates `lower_bin_id` (line 103) and then computes `pos_index = (param.bin_id - position.lower_bin_id)` (line 110). Since `lower_bin_id` was just updated to `param.bin_id`, `pos_index` becomes 0 for the new bin. However, all previously stored liquidity shares in the `liquidity_shares` array are now at wrong indices -- they were stored relative to the *old* `lower_bin_id`, but the array is not shifted.

```rust
if param.bin_id < position.lower_bin_id {
    position.lower_bin_id = param.bin_id;  // Changes the base index
}
// ...
let pos_index = (param.bin_id - position.lower_bin_id) as usize; // Now stale for old entries
```

**Impact:** Position shares become misaligned with actual bin IDs. This causes incorrect fee calculations, incorrect removal amounts, and potential double-counting or loss of liquidity tracking. If LPs add liquidity to bins below their current range, all their previous shares become unreachable at their correct bin IDs.

**Recommendation:** Either prohibit expanding `lower_bin_id` downward (require new bins to be within the existing range), or shift all existing shares in the array when `lower_bin_id` changes.

---

### H-02: Same-Bin Position Index Collision in `move_liquidity`

**Severity:** HIGH
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/move_liquidity.rs`
**Lines:** 103-122

**Description:**
The same `lower_bin_id` mutation issue from H-01 exists here. When `dst_bin_id < position.lower_bin_id`, the code updates `lower_bin_id` (line 111), then computes `dst_pos_idx = (dst_bin_id - position.lower_bin_id)` which yields 0. But `src_pos_idx` was computed on line 103 using the *old* `lower_bin_id`, so it now points to the wrong slot.

Additionally, the subtraction on line 103 `(src_bin_id - position.lower_bin_id) as usize` can underflow to a very large number if `src_bin_id < position.lower_bin_id` (though the `< MAX_BINS_PER_POSITION` check on line 104 would catch out-of-bounds -- it silently skips the update rather than erroring).

```rust
let src_pos_idx = (src_bin_id - position.lower_bin_id) as usize;
if src_pos_idx < MAX_BINS_PER_POSITION {
    position.liquidity_shares[src_pos_idx] = position.liquidity_shares[src_pos_idx]
        .saturating_sub(amount);
}
// Bounds expand here...
if dst_bin_id < position.lower_bin_id {
    position.lower_bin_id = dst_bin_id;
}
```

**Impact:** Position shares become corrupted. Liquidity can be moved but the position's internal accounting becomes inconsistent, potentially allowing double-withdrawal or orphaned liquidity.

**Recommendation:** Compute all indices after bounds updates, or prevent bounds changes during move operations.

---

### H-03: Bitmap Collision - `bin_id.rem_euclid(896)` Causes Aliasing Across Bin Arrays

**Severity:** HIGH
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/add_liquidity.rs` (Line 98)
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/swap.rs` (Line 137)
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/remove_liquidity.rs` (Line 106)
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/move_liquidity.rs` (Lines 84, 99)

**Description:**
The tick map has only 896 bits (`[u64; 14]`), and bin IDs are mapped to bitmap positions using `bin_id.rem_euclid(896)`. Since bin IDs can span a much larger range (i32), multiple distinct bin IDs map to the same bit. For example, bin 0 and bin 896 both map to bit 0.

```rust
let bit_index = param.bin_id.rem_euclid(896) as u32;
bitmap::set_bit(&mut tick_map.bitmap, bit_index);
```

**Impact:**
1. **False positives in swap traversal:** The swap instruction uses the bitmap to find the next active bin. Aliased bits can cause the swap to attempt to access bins that are actually empty, wasting compute or causing incorrect behavior.
2. **Premature bit clearing:** When `remove_liquidity` empties bin 0 and clears bit 0, bin 896 (which may still have liquidity) becomes invisible to swap traversal, causing those funds to be skipped during swaps.
3. **Swap routing errors:** During `next_set_bit` traversal, the swap may jump to a completely wrong bin because the bit index is converted back to `current_bin_id = next as i32` (swap.rs line 151), which only produces values in [0, 895], losing the actual bin's array offset.

**Recommendation:** Either expand the bitmap to cover the full bin range, or use per-bin-array bitmaps (one bitmap per BinArray, each covering 64 bins), or restrict bin IDs to [0, 895].

---

### H-04: Swap Bin Crossing Resets `current_bin_id` to Bitmap Index Instead of Actual Bin ID

**Severity:** HIGH
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/swap.rs`
**Lines:** 149-153

**Description:**
When a bin is exhausted during swap, the code searches the bitmap for the next active bit and sets `current_bin_id = next as i32` where `next` is a bit index in [0, 895]. This completely loses the actual bin ID context.

```rust
match next_bit {
    Some(next) => {
        current_bin_id = next as i32;  // Bug: next is a bitmap index, not a bin ID
    }
    None => break,
}
```

The swap loop then validates `expected_array_index == bin_array.index` on line 73, and computes the price using this corrupted `current_bin_id`. If the pool's active bin was at ID 900 (which maps to bitmap bit 4), after crossing, `current_bin_id` becomes some value in [0, 895], completely changing the price.

**Impact:** After any bin crossing during a swap, the price calculation becomes incorrect. The swapper receives tokens at a wrong price, and `pool.active_bin_id` is permanently corrupted (line 163). This can be exploited for arbitrage or to manipulate the pool's active price.

**Recommendation:** The bitmap must map bit indices back to actual bin IDs, or the swap logic needs to use the bin_array index to reconstruct the actual bin ID from the bitmap position.

---

### H-05: Fee Computation Uses Global Fee Growth Instead of Per-Bin Fee Growth

**Severity:** HIGH
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/claim_fees.rs`
**Lines:** 51-60

**Description:**
The `claim_fees` handler computes fees using `pool.fee_growth_global_x` and the position's aggregate `total_shares`. In a concentrated liquidity AMM, fees should be computed per-bin (since each bin accumulates fees independently based on swaps through that specific bin). The code instead uses a single global fee growth accumulator, which means:

1. Fees are distributed proportionally to total shares regardless of which bins were active during swaps.
2. A position concentrated in a single inactive bin would receive the same fee proportion as a position in the most-traded bin.

```rust
let fees_x = fee_math::compute_fees_owed(
    pool.fee_growth_global_x,
    position.fee_growth_inside_x,
    total_shares,
);
```

Meanwhile, per-bin fee growth (`bin.fee_growth_x`, `bin.fee_growth_y`) is computed during swaps (swap.rs lines 109, 113) but never used.

**Impact:** Fee distribution is incorrect. LPs in inactive bins earn fees they shouldn't, while LPs in heavily-traded bins are underpaid. This fundamentally breaks the concentrated liquidity value proposition and allows "fee farming" by creating positions in cheap, unused bins.

**Recommendation:** Implement per-bin fee claiming that iterates through the position's bins, computing fees using each bin's `fee_growth_x`/`fee_growth_y` relative to the position's per-bin checkpoints.

---

### H-06: `claim_fees` Does Not Subtract Claimed Fees From Pool Vault Accounting

**Severity:** HIGH
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/claim_fees.rs`
**Lines:** 40-121

**Description:**
When fees are claimed, the handler transfers tokens from the vault but never reduces `pool.protocol_fees_x`/`pool.protocol_fees_y` or adjusts any pool-level accounting to reflect the outflow. The `pool` account is loaded with `load()` (read-only, line 41), not `load_mut()`.

Furthermore, there is no check that the vault actually contains enough tokens to cover the claimed fees. If the fee growth math produces a value larger than what's in the vault (due to rounding accumulation across many positions), the CPI transfer will fail, but this creates a race condition where the first claimers succeed and later claimers are stuck.

**Impact:** Pool state does not track fee outflows. Combined with H-05's incorrect fee distribution, this can lead to more fees being claimed than were actually collected, eventually draining the vault below the amount needed for liquidity withdrawals.

**Recommendation:** Load pool as mutable, track total fees claimed, and validate vault balance sufficiency.

---

### H-07: No Protocol Fee Withdrawal Mechanism

**Severity:** HIGH
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/state/pool.rs` (Lines 35-37)
**File:** All instruction handlers

**Description:**
The pool accumulates `protocol_fees_x` and `protocol_fees_y` (incremented in swap.rs lines 111, 115), but there is no instruction to withdraw these fees. The protocol fee accumulation permanently locks tokens in the vault with no retrieval path.

**Impact:** Protocol fees are permanently locked. This is a denial-of-funds issue for the protocol operator.

**Recommendation:** Add a `claim_protocol_fees` instruction gated to `pool.authority`.

---

## MEDIUM Findings

### M-01: `init-if-needed` Feature Enabled But Not Used

**Severity:** MEDIUM
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/Cargo.toml`
**Line:** 20

**Description:**
The `init-if-needed` Anchor feature is enabled:
```toml
anchor-lang = { version = "0.30.1", features = ["init-if-needed"] }
```

This feature is known to be dangerous as it allows account reinitialization attacks if misused. While no current instruction uses `init_if_needed`, enabling the feature opens the door for future accidental use.

**Impact:** No immediate exploit, but increases attack surface for future development.

**Recommendation:** Remove the `init-if-needed` feature unless explicitly required.

---

### M-02: `bin_array` Has No PDA Validation in `add_liquidity`, `swap`, `remove_liquidity`, `move_liquidity`

**Severity:** MEDIUM
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/add_liquidity.rs` (Lines 27-28)
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/swap.rs` (Lines 21-22)
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/remove_liquidity.rs` (Lines 19-20)
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/move_liquidity.rs` (Lines 18-19)

**Description:**
The `bin_array` account is declared as:
```rust
#[account(mut)]
pub bin_array: AccountLoader<'info, BinArray>,
```

It only has a runtime check `require!(bin_array.pool == pool_key)` in the handler. There is no PDA seed verification via `seeds = [...]` in the account constraint. While the `AccountLoader` verifies the discriminator (ensuring it's a valid `BinArray` account), an attacker could create a fake `BinArray` account with the correct discriminator and matching `pool` field through a different program, then pass it to these instructions.

**Impact:** On Anchor 0.30.1, `AccountLoader` checks the account discriminator and that the account is owned by the program, which mitigates fake accounts from other programs. However, the lack of PDA verification means a malicious pool authority could potentially create multiple `BinArray` accounts for the same index (if they found a way to bypass `init` uniqueness) and cause state confusion.

**Recommendation:** Add explicit PDA seed constraints:
```rust
seeds = [b"bin_array", pool.key().as_ref(), &expected_index.to_le_bytes()],
bump = bin_array.load()?.bump,
```

---

### M-03: Fee Calculation Applied Before Swap, Then Re-Applied Per Consumed Amount

**Severity:** MEDIUM
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/swap.rs`
**Lines:** 80-104

**Description:**
The swap loop computes the fee twice with different bases:

1. Line 81: `fee = compute_fee(remaining_in, total_fee_bps)` -- fee on total remaining input
2. Line 82: `amount_after_fee = remaining_in.saturating_sub(fee)` -- swap uses the reduced amount
3. Line 102: `fee_for_consumed = compute_fee(amount_consumed, total_fee_bps)` -- fee recomputed on consumed amount
4. Line 122-123: `consumed_with_fee = amount_consumed + fee_for_consumed` subtracted from `remaining_in`

The fee deducted from the user's input (step 1) is based on `remaining_in`, but the fee accounted for in state (step 3) is based on `amount_consumed`. If the bin is not fully consumed, `amount_consumed == amount_after_fee` and `fee_for_consumed < fee`. The difference `fee - fee_for_consumed` is silently lost -- it's deducted from the user's perspective but never accounted for in either LP fees or protocol fees.

Example: remaining_in = 1000, fee_bps = 100 (1%). fee = 10, amount_after_fee = 990. If the bin absorbs all 990, amount_consumed = 990, fee_for_consumed = 9. consumed_with_fee = 999. remaining_in becomes 1. The user paid 999 but only 9 was recorded as fee. The extra 1 token of fee is not tracked anywhere.

**Impact:** Small amounts of fees are lost in each swap iteration. Over many swaps, this accumulates as tokens trapped in the vault with no claimant.

**Recommendation:** Compute fees consistently -- either deduct fee from input once and use that single fee value for accounting, or compute fee only on the consumed amount.

---

### M-04: No Pause/Unpause Mechanism

**Severity:** MEDIUM
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/state/pool.rs` (Line 39)
**File:** All instruction handlers

**Description:**
The `is_paused` field exists and is checked in handlers (`require!(pool.is_paused == 0, VelocityError::PoolPaused)`), but there is no instruction to set `is_paused = 1` or `is_paused = 0`. The emergency pause mechanism is non-functional.

**Impact:** In case of an exploit or emergency, the pool cannot be paused. The emergency mechanism exists in state but cannot be activated.

**Recommendation:** Add `pause_pool` and `unpause_pool` instructions restricted to `pool.authority`.

---

### M-05: `active_bin_id` Range Not Validated in `initialize_pool`

**Severity:** MEDIUM
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/initialize_pool.rs`
**Lines:** 29-51

**Description:**
The `active_bin_id` parameter is an i32 with no range validation. Given the bitmap covers only 896 bits and `bin_id.rem_euclid(896)` is used for mapping, extreme values of `active_bin_id` combined with `get_price_from_bin_id` using binary exponentiation could produce extreme prices (overflow/underflow in Q64.64), or bin IDs that can never be reached by the bitmap traversal in swaps.

**Impact:** A pool can be initialized with an active bin ID that makes swaps fail or produce extreme prices.

**Recommendation:** Validate `active_bin_id` falls within a reasonable range consistent with the bitmap size and Q64.64 price precision.

---

### M-06: Token Pair Ordering Not Enforced

**Severity:** MEDIUM
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/initialize_pool.rs`
**Lines:** 13, 29-51

**Description:**
The pool PDA seeds include `token_mint_x.key()` and `token_mint_y.key()` in that order, but there is no constraint requiring `mint_x < mint_y` (canonical ordering). This means two pools can be created for the same token pair: one with (A, B) and one with (B, A), fragmenting liquidity.

Additionally, there is no check that `token_mint_x != token_mint_y`, allowing a pool to be created with the same token on both sides.

**Impact:** Liquidity fragmentation and potential confusion. Same-token pools could be used for griefing or fee extraction attacks.

**Recommendation:** Require `token_mint_x.key() < token_mint_y.key()` and `token_mint_x.key() != token_mint_y.key()`.

---

### M-07: `move_liquidity` Position Shares Silently Skipped When Out of Bounds

**Severity:** MEDIUM
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/move_liquidity.rs`
**Lines:** 103-122

**Description:**
When `src_pos_idx >= MAX_BINS_PER_POSITION` or `dst_pos_idx >= MAX_BINS_PER_POSITION`, the position share updates are silently skipped (via the `if` guards). The bin-level liquidity is still moved, but the position's share tracking is not updated.

```rust
if src_pos_idx < MAX_BINS_PER_POSITION {
    position.liquidity_shares[src_pos_idx] = ...;
}
// ...
if dst_pos_idx < MAX_BINS_PER_POSITION {
    position.liquidity_shares[dst_pos_idx] = ...;
}
```

**Impact:** If a move results in out-of-bounds position indices, the bin liquidity changes but the position loses track of it. The liquidity becomes orphaned -- it exists in the bin but no position claims it, and it cannot be removed by the original owner. Combined with H-01/H-02, this is easily triggered.

**Recommendation:** Return an error instead of silently skipping when position indices are out of bounds.

---

### M-08: `remove_liquidity` Position Index Can Silently Skip for Out-of-Bounds

**Severity:** MEDIUM
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/remove_liquidity.rs`
**Lines:** 111-115

**Description:**
Same pattern as M-07. The position share decrement on removal is guarded by `if pos_index < MAX_BINS_PER_POSITION` and silently does nothing if out of bounds. Combined with the position index corruption from H-01, a user could remove liquidity from a bin without reducing their position shares, then use those shares again.

```rust
let pos_index = (bin_id - position.lower_bin_id) as usize;
if pos_index < MAX_BINS_PER_POSITION {
    position.liquidity_shares[pos_index] = position.liquidity_shares[pos_index]
        .saturating_sub(share_amount);
}
```

**Impact:** Position shares are not properly decremented, enabling potential double-withdrawal.

**Recommendation:** Return an error when `pos_index >= MAX_BINS_PER_POSITION`.

---

## LOW Findings

### L-01: `initialize_bin_array` Restricted to Pool Authority

**Severity:** LOW
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/initialize_bin_array.rs`
**Lines:** 20-23

**Description:**
Only the pool authority can create bin arrays:
```rust
constraint = authority.key() == pool.load()?.authority,
```

This means LPs cannot add liquidity to bins whose bin array hasn't been initialized yet, creating a dependency on the pool creator. In a permissionless AMM, any LP should be able to extend the bin range.

**Impact:** Reduced protocol usability. The pool authority becomes a bottleneck for supporting new price ranges.

**Recommendation:** Consider allowing any payer to initialize bin arrays, since the PDA uniqueness constraint already prevents duplicates.

---

### L-02: `q64_mul` Can Silently Overflow

**Severity:** LOW
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/math/bin_math.rs`
**Lines:** 56-71

**Description:**
The `q64_mul` function uses unchecked arithmetic on line 69 (`lo_hi + hi_lo + (lo_lo >> 64)`) which can overflow. Line 70 uses `checked_shl(64).unwrap_or(0)` which saturates on overflow but silently drops the high bits.

```rust
let mid = lo_hi + hi_lo + (lo_lo >> 64);  // Can overflow u128
hi_hi.checked_shl(64).unwrap_or(0) + mid  // Can overflow u128
```

**Impact:** For very large Q64.64 values (prices at extreme bin IDs), multiplication silently wraps or produces incorrect results. This affects price computation at extreme bin IDs.

**Recommendation:** Use checked arithmetic and return a `Result` or use 256-bit intermediates.

---

### L-03: `q64_div` Approximate Division for Large Values

**Severity:** LOW
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/math/bin_math.rs`
**Lines:** 75-112

**Description:**
The `q64_div` function uses an approximation for the case when `a >= 2^64`. Line 103 `let hi_remainder = a_hi * (r_unit + 1)` can overflow if `a_hi` and `r_unit` are both large. The overall approach with `saturating_add` on line 111 means the result is capped at `u128::MAX` rather than producing an error.

**Impact:** Price calculations for extreme bin IDs may be inaccurate, leading to slightly incorrect swap amounts.

**Recommendation:** Document the precision bounds and add range checks, or use a 256-bit library.

---

### L-04: `compute_swap_amount` Uses `q64_mul` With u64-as-u128 (Precision Loss)

**Severity:** LOW
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/math/bin_math.rs`
**Lines:** 118-157

**Description:**
In `compute_swap_amount`, `amount_in as u128` is treated as a Q64.64 value in `q64_mul(amount_in as u128, price)`. However, `amount_in` is a plain u64, not a Q64.64 value. The `q64_mul` function computes `(a * b) >> 64`, so passing a plain integer as `a` effectively computes `amount_in * price >> 64`, which is correct for converting from token X to token Y. However, for very small amounts, the `>> 64` shift truncates everything to 0, meaning small swaps produce 0 output.

**Impact:** Swaps of very small amounts may produce 0 output but still consume the input, resulting in a loss for the swapper. The `min_amount_out` check would catch this if set to > 0.

**Recommendation:** Add a minimum output check independent of slippage, or document the minimum viable swap amount.

---

### L-05: No `close` Instruction for Position Accounts

**Severity:** LOW
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/state/position.rs`

**Description:**
Position accounts are initialized with rent-exempt balance but there is no instruction to close them and reclaim the SOL rent. Empty positions (after full withdrawal) permanently occupy space.

**Impact:** Users cannot recover the SOL rent from their position accounts.

**Recommendation:** Add a `close_position` instruction that verifies all shares are zero and closes the account, refunding rent to the owner.

---

## INFORMATIONAL Findings

### I-01: `zero_copy(unsafe)` Usage

**Severity:** INFO
**File:** All state files

**Description:**
All accounts use `#[account(zero_copy(unsafe))]`. The `unsafe` variant skips alignment checks. The layout comments show the developers have manually verified alignment, and `bytemuck::Pod` + `bytemuck::Zeroable` are derived for `Bin`, providing compile-time safety for that struct. The other state structs (`PoolState`, `BinArray`, `TickMap`, `Position`) use `zero_copy(unsafe)` directly without `bytemuck` derives.

**Impact:** If layout assumptions are wrong, data corruption could occur. The manual alignment verification comments appear correct.

**Recommendation:** Consider adding `bytemuck::Pod` and `bytemuck::Zeroable` derives to all state structs for compile-time layout verification.

---

### I-02: No Event Emission

**Severity:** INFO
**File:** All instruction handlers

**Description:**
No instruction emits Anchor events. This makes it impossible for off-chain indexers to efficiently track swaps, liquidity changes, fee claims, or pool creation.

**Impact:** No off-chain observability. Cannot build UIs, analytics, or arbitrage bots without parsing raw transaction logs.

**Recommendation:** Add `emit!()` events for all state-changing instructions.

---

### I-03: `MAX_BIN_CROSSINGS` Is Very Low

**Severity:** INFO
**File:** `/Users/clawd/velocity-amm/programs/velocity-amm/src/instructions/swap.rs`
**Line:** 8

**Description:**
`MAX_BIN_CROSSINGS` is set to 4. For large swaps across many bins, this will cause partial fills or failures. This is a design choice for compute budget limits but may impact usability.

**Impact:** Large swaps may fail or be partially filled.

**Recommendation:** Document this limitation. Consider making it configurable or implementing multi-instruction swap completion.

---

### I-04: No Reentrancy Risk via CPI

**Severity:** INFO

**Description:**
All CPI calls are to the SPL Token program, which does not invoke callbacks. All mutable borrows are dropped before CPI calls (e.g., swap.rs line 170-172). There is no reentrancy risk in the current implementation.

---

## Summary Table

| ID | Severity | Title | File(s) |
|----|----------|-------|---------|
| C-01 | CRITICAL | Unvalidated token mints in initialize_pool | initialize_pool.rs:18-21 |
| C-02 | CRITICAL | Unvalidated mint linkage in initialize_vaults | initialize_vaults.rs:10-12 |
| C-03 | CRITICAL | Missing ownership validation on user token accounts | remove_liquidity.rs, claim_fees.rs, swap.rs |
| C-04 | CRITICAL | Remove liquidity has no position shares validation | remove_liquidity.rs:73-114 |
| H-01 | HIGH | Position index corruption when lower_bin_id changes | add_liquidity.rs:101-116 |
| H-02 | HIGH | Same issue in move_liquidity | move_liquidity.rs:103-122 |
| H-03 | HIGH | Bitmap collision from rem_euclid(896) aliasing | Multiple files |
| H-04 | HIGH | Swap sets current_bin_id to bitmap index, not actual bin ID | swap.rs:149-153 |
| H-05 | HIGH | Fee claiming uses global growth instead of per-bin growth | claim_fees.rs:51-60 |
| H-06 | HIGH | Claimed fees not subtracted from pool accounting | claim_fees.rs:40-121 |
| H-07 | HIGH | No protocol fee withdrawal mechanism | pool.rs:35-37 |
| M-01 | MEDIUM | init-if-needed feature enabled but unused | Cargo.toml:20 |
| M-02 | MEDIUM | No PDA validation on bin_array in 4 instructions | Multiple files |
| M-03 | MEDIUM | Double fee computation with lost remainder | swap.rs:80-123 |
| M-04 | MEDIUM | Pause mechanism exists in state but is not functional | pool.rs:39, all handlers |
| M-05 | MEDIUM | No range validation on active_bin_id | initialize_pool.rs:29-51 |
| M-06 | MEDIUM | Token pair ordering not enforced; same-token pool possible | initialize_pool.rs |
| M-07 | MEDIUM | move_liquidity silently skips out-of-bounds position updates | move_liquidity.rs:103-122 |
| M-08 | MEDIUM | remove_liquidity silently skips out-of-bounds position updates | remove_liquidity.rs:111-115 |
| L-01 | LOW | Bin array creation restricted to authority | initialize_bin_array.rs:20-23 |
| L-02 | LOW | q64_mul can silently overflow | bin_math.rs:56-71 |
| L-03 | LOW | q64_div approximate for large values | bin_math.rs:75-112 |
| L-04 | LOW | Small swap amounts produce zero output | bin_math.rs:118-157 |
| L-05 | LOW | No close instruction for position accounts | position.rs |
| I-01 | INFO | zero_copy(unsafe) without bytemuck on all structs | All state files |
| I-02 | INFO | No event emission | All instruction handlers |
| I-03 | INFO | MAX_BIN_CROSSINGS is very low (4) | swap.rs:8 |
| I-04 | INFO | No reentrancy risk (positive finding) | N/A |

---

## Conclusion

The Velocity AMM contains multiple critical vulnerabilities that would allow fund theft in a production environment. The most severe issues are:

1. **C-04 (Remove Liquidity Shares Bypass):** Any LP can drain any bin's liquidity regardless of their actual shares, enabling direct theft of other users' funds.
2. **H-04 (Bitmap-to-BinID Mapping):** After any bin crossing in a swap, the active bin ID is permanently corrupted, breaking all subsequent swaps and price discovery.
3. **H-03 (Bitmap Aliasing):** The 896-bit bitmap is insufficient for the bin ID space, causing bins to shadow each other.
4. **H-05/H-06 (Fee Accounting):** Fee distribution is fundamentally broken -- it uses global accumulators instead of per-bin tracking, and claimed fees are not properly accounted.

**The program should not be deployed until all CRITICAL and HIGH findings are resolved.** A re-audit is recommended after remediation.
