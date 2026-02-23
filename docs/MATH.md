# MnM — Mathematical Foundations

## 1. Q64.64 Fixed-Point Arithmetic

MnM uses Q64.64 fixed-point numbers for all price and fee calculations. A Q64.64 number is a `u128` where the upper 64 bits represent the integer part and the lower 64 bits represent the fractional part.

### 1.1 Representation

```
value = raw_u128 / 2^64
```

The constant `Q64_ONE` represents 1.0:

```rust
pub const Q64_ONE: u128 = 1u128 << 64;  // = 18_446_744_073_709_551_616
```

**Range:** [0, 2^64 - 2^(-64)] with precision of 2^(-64) ≈ 5.4 × 10⁻²⁰.

### 1.2 Multiplication

Multiplying two Q64.64 numbers produces a 256-bit intermediate result. The result is right-shifted by 64 to return to Q64.64.

Since Rust has no native u256, multiplication is decomposed via schoolbook splitting:

```
a = a_hi × 2^64 + a_lo
b = b_hi × 2^64 + b_lo

(a × b) >> 64 = a_hi×b_hi × 2^64
              + a_hi×b_lo
              + a_lo×b_hi
              + (a_lo×b_lo >> 64)
```

Implementation uses `saturating_add` and `checked_shl` with `unwrap_or(0)` to handle overflow gracefully. If the result exceeds u128 range, it saturates rather than panicking — downstream slippage checks catch any invalid results.

### 1.3 Division

Division requires left-shifting the numerator by 64 before dividing:

```
q64_div(a, b) = (a << 64) / b
```

For `a >= 2^64`, the left-shift overflows u128. MnM handles this with a split algorithm:

```
a = a_hi × 2^64 + a_lo
(a << 64) / b = a_hi × (2^128 / b) + (a_lo << 64) / b + carry_adjustment
```

Division by zero saturates to `u128::MAX` rather than panicking.

---

## 2. Price Computation via Binary Exponentiation

### 2.1 Bin Price Formula

```
price(i) = (1 + bin_step/10000) ^ i
```

In Q64.64:
```
base = Q64_ONE + (Q64_ONE × bin_step) / 10000
price = pow_q64(base, |i|)
if i < 0: price = Q64_ONE² / price
```

### 2.2 Binary Exponentiation (Square-and-Multiply)

```rust
fn pow_q64(base: u128, exp: u32) -> u128 {
    let mut result = Q64_ONE;
    let mut b = base;
    let mut e = exp;
    while e > 0 {
        if e & 1 == 1 { result = q64_mul(result, b); }
        b = q64_mul(b, b);
        e >>= 1;
    }
    result
}
```

**Complexity:** O(log₂(|bin_id|)) multiplications. For max bin IDs this is at most ~17 iterations.

### 2.3 Negative Exponents

For negative bin IDs: `price(-n) = Q64_ONE / pow_q64(base, n)`

**Symmetry:** `price(n) × price(-n) ≈ Q64_ONE` (approximate due to rounding).

### 2.4 Safe Bin Range

Maximum safe bin ID: `≈ 440,000 / bin_step` (capped at 100,000).

Beyond this range, prices saturate: positive overflow → `u128::MAX`, negative overflow → `1` (minimum representable).

---

## 3. Bitmap Operations

### 3.1 Two-Level Bitmap Structure

**TickMap** — `[u64; 14]` (896 bits): global index using `bin_id.rem_euclid(896)` for cross-array discovery.

**BinArray `active_bins`** — `u64` (64 bits): per-array bitmap with 1:1 mapping from inner_index to bit position. This is the primary lookup during swap traversal.

### 3.2 Operations

```rust
// Set bit
bitmap[word] |= 1u64 << offset;

// Clear bit
bitmap[word] &= !(1u64 << offset);

// Test bit
(bitmap[word] >> offset) & 1 == 1
```

### 3.3 Next Set Bit (Increasing)

1. Mask out bits below `from`: `masked = word & (!0 << bit_offset)`
2. If `masked != 0`: result = `word_index × 64 + masked.trailing_zeros()`
3. Else scan subsequent words

### 3.4 Next Set Bit (Decreasing)

1. Mask out bits above `from`: `masked = word & ((1 << (bit_offset+1)) - 1)`
2. If `masked != 0`: result = `word_index × 64 + 63 - masked.leading_zeros()`
3. Else scan preceding words

**Complexity:** O(1) per word via hardware intrinsics (`trailing_zeros`/`leading_zeros`), bounded by 14 words for TickMap or 1 word for active_bins.

---

## 4. Fee Accumulator Arithmetic

### 4.1 Per-Bin Fee Growth Update

When a swap generates `lp_fee` in a bin with `total_bin_liquidity`:

```
delta = (lp_fee << 64) / total_bin_liquidity    // Q64.64 per unit
bin.fee_growth = bin.fee_growth.wrapping_add(delta)
```

### 4.2 Position Fee Computation

```
delta = bin.fee_growth.wrapping_sub(position.checkpoint)
fees_owed = (delta × position_shares) >> 64
```

Split multiplication avoids overflow:
```
delta_hi = delta >> 64
delta_lo = delta & MASK_64
fees = delta_hi × shares + (delta_lo × shares) >> 64
```

Wrapping subtraction correctly handles accumulator wrap-around.

### 4.3 Example

```
1. Swap generates 1000 LP fee, bin has 500 total liquidity
   growth = (1000 << 64) / 500 = 2 × Q64_ONE

2. Position has 250 shares, checkpoint = 0
   delta = 2 × Q64_ONE
   fees = (2 × Q64_ONE × 250) >> 64 = 500 tokens
```

---

## 5. Swap Math

### 5.1 Fee Deduction (Ceiling Division)

```
fee = ceil(amount × fee_bps / 10000) = (amount × fee_bps + 9999) / 10000
amount_for_swap = amount - lp_fee - protocol_fee
```

### 5.2 Single-Bin Swap

**X → Y:** `amount_y_out = min(amount_x × price >> 64, bin.liquidity_y)`

If bin fully drained: `amount_x_consumed = bin.liquidity_y / price`

**Y → X:** `amount_x_out = min(amount_y / price, bin.liquidity_x)`

If bin fully drained: `amount_y_consumed = bin.liquidity_x × price >> 64`

### 5.3 Cross-Bin Swap Loop

```
remaining = effective_amount_in  // post-transfer-fee for Token-2022
total_out = 0
crossings = 0

while remaining > 0 and crossings <= 4:
    fee = ceil_fee(remaining)
    after_fee = remaining - fee
    
    (out, consumed) = compute_swap(after_fee, bin, price, direction)
    
    // Recalculate fee if bin not fully consumed
    if consumed < after_fee:
        fee = ceil_fee(consumed)
    
    distribute_fees(fee, bin)
    total_out += out
    remaining -= consumed + fee
    
    if bin exhausted:
        crossings++
        shift_eligible_liquidity()  // if cooldown allows
        advance_to_next_active_bin()

require(total_out >= min_amount_out)
```

### 5.4 Shift Liquidity Ratio Maintenance

During swaps, the shift participation ratio is maintained:

**Input side (tokens entering bin):**
```
shift_add = amount_consumed × min(shift_liq, total_liq) / total_liq
shift_liquidity += shift_add
```

**Output side (tokens leaving bin):**
```
shift_sub = amount_out × min(shift_liq, total_liq) / total_liq
shift_liquidity -= shift_sub
```

Safety cap enforced: `shift_liquidity = min(shift_liquidity, liquidity)` after every swap step.
