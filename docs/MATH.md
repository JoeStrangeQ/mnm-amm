# Velocity AMM -- Mathematical Foundations

## 1. Q64.64 Fixed-Point Arithmetic

Velocity uses Q64.64 fixed-point numbers for all price and fee calculations. A Q64.64 number is a `u128` where the upper 64 bits represent the integer part and the lower 64 bits represent the fractional part.

### 1.1 Representation

```
value = raw_u128 / 2^64
```

The constant `Q64_ONE` represents 1.0:

```rust
pub const Q64_ONE: u128 = 1u128 << 64;  // = 18_446_744_073_709_551_616
```

**Range:** [0, 2^64 - 2^(-64)] with precision of 2^(-64) ~ 5.4 * 10^(-20).

### 1.2 Multiplication

Multiplying two Q64.64 numbers produces a 256-bit intermediate result. We need to right-shift by 64 to get the Q64.64 result.

Since Rust does not have a native u256 type, the multiplication is decomposed using schoolbook splitting:

```
a = a_hi * 2^64 + a_lo
b = b_hi * 2^64 + b_lo

a * b = a_hi*b_hi * 2^128
      + (a_hi*b_lo + a_lo*b_hi) * 2^64
      + a_lo*b_lo

(a * b) >> 64 = a_hi*b_hi * 2^64
              + a_hi*b_lo
              + a_lo*b_hi
              + (a_lo*b_lo >> 64)
```

Implementation:

```rust
pub fn q64_mul(a: u128, b: u128) -> u128 {
    let a_lo = a & 0xFFFFFFFFFFFFFFFF;
    let a_hi = a >> 64;
    let b_lo = b & 0xFFFFFFFFFFFFFFFF;
    let b_hi = b >> 64;

    let lo_lo = a_lo * b_lo;
    let lo_hi = a_lo * b_hi;
    let hi_lo = a_hi * b_lo;
    let hi_hi = a_hi * b_hi;

    let mid = lo_hi + hi_lo + (lo_lo >> 64);
    hi_hi.checked_shl(64).unwrap_or(0) + mid
}
```

The `checked_shl` with `unwrap_or(0)` saturates on overflow rather than panicking.

### 1.3 Division

Division in Q64.64 requires left-shifting the numerator by 64 before dividing:

```
q64_div(a, b) = (a << 64) / b
```

```rust
pub fn q64_div(a: u128, b: u128) -> u128 {
    if b == 0 {
        return u128::MAX;  // Saturate on division by zero
    }
    (a << 64) / b
}
```

Division by zero saturates to `u128::MAX` rather than panicking. This is a deliberate design choice: overflow is handled by downstream slippage checks rather than program aborts.

**Precision note:** The left-shift truncates if `a >= 2^64`. This is acceptable because prices are bounded by the bin range.

---

## 2. Price Computation via Binary Exponentiation

### 2.1 Bin Price Formula

The price of bin `i` with bin step `s` (in basis points) is:

```
price(i) = (1 + s/10000) ^ i
```

In Q64.64:

```
base = Q64_ONE + (Q64_ONE * s) / 10000
price = pow_q64(base, |i|)
if i < 0: price = Q64_ONE / price
```

### 2.2 Binary Exponentiation (Square-and-Multiply)

Computing `base^exp` in O(log exp) multiplications:

```rust
fn pow_q64(base: u128, exp: u32) -> u128 {
    if exp == 0 { return Q64_ONE; }

    let mut result = Q64_ONE;
    let mut b = base;
    let mut e = exp;

    while e > 0 {
        if e & 1 == 1 {
            result = q64_mul(result, b);
        }
        b = q64_mul(b, b);
        e >>= 1;
    }
    result
}
```

**Complexity:** O(log2(|bin_id|)) Q64.64 multiplications. For a maximum bin ID of ~900, this is at most 10 iterations.

### 2.3 Negative Exponents

For negative bin IDs, compute the positive exponentiation first, then take the reciprocal:

```
price(-n) = 1 / price(n) = Q64_ONE / pow_q64(base, n)
```

**Symmetry property:** `price(n) * price(-n) ~ Q64_ONE` (approximate due to rounding).

### 2.4 Price Range

With `bin_step` in [1, 500]:
- Minimum step: 0.01% per bin
- Maximum step: 5.00% per bin
- For bin_step=10 (0.10%) and bin_id=1000: price ~ 2.7182 (approximately `e`)
- The TickMap covers 896 bins, giving a price range ratio of `(1 + s/10000)^896`

---

## 3. Bitmap Operations

The TickMap uses `[u64; 14]` (896 bits) to track which bins have non-zero liquidity.

### 3.1 Bit Addressing

```
word_index = bit_index / 64
bit_offset = bit_index % 64
```

### 3.2 Set Bit

```rust
bitmap[word_index] |= 1u64 << bit_offset;
```

### 3.3 Clear Bit

```rust
bitmap[word_index] &= !(1u64 << bit_offset);
```

### 3.4 Test Bit

```rust
(bitmap[word_index] >> bit_offset) & 1 == 1
```

### 3.5 Next Set Bit (Right / Increasing)

To find the next active bin at or above index `from`:

1. Mask out bits below `from` in the current word: `masked = word & (!0 << bit_offset)`
2. If `masked != 0`: result is `word_index * 64 + masked.trailing_zeros()`
3. Otherwise, scan subsequent words for the first non-zero word

**Complexity:** O(1) per word via `trailing_zeros()` hardware intrinsic, bounded by 14 words.

### 3.6 Next Set Bit (Left / Decreasing)

To find the next active bin at or below index `from`:

1. Mask out bits above `from` in the current word: `masked = word & ((1 << (bit_offset+1)) - 1)`
2. If `masked != 0`: result is `word_index * 64 + 63 - masked.leading_zeros()`
3. Otherwise, scan preceding words in reverse

### 3.7 Population Count

```rust
bitmap.iter().map(|w| w.count_ones()).sum()
```

Total active bins in O(14) using the `popcnt` hardware intrinsic.

---

## 4. Fee Accumulator Arithmetic

### 4.1 Global Fee Growth Update

When a swap generates `fee_amount` in a bin with `total_liquidity`:

```
delta = (fee_amount << 64) / total_liquidity    // Q64.64 per unit liquidity
fee_growth_global = fee_growth_global.wrapping_add(delta)
```

Wrapping addition allows the accumulator to overflow and wrap around `u128::MAX` without loss of correctness.

### 4.2 Position Fee Computation

A position stores a checkpoint of the global fee growth at the time of last update. Owed fees are:

```
delta = fee_growth_current.wrapping_sub(fee_growth_checkpoint)
fees_owed = (delta * liquidity) >> 64
```

Wrapping subtraction correctly computes the delta even when the accumulator has wrapped.

**Correctness condition:** A position must be updated (fees claimed or liquidity modified) at least once every `u128::MAX / max_fee_rate` fee events. In practice, this is an astronomically large number and will never be reached.

### 4.3 Example Round-Trip

```
1. Swap generates 1000 token fee, pool has 500 total liquidity
   growth = (1000 << 64) / 500 = 2 * Q64_ONE

2. Position has 250 liquidity, checkpoint = 0
   delta = 2 * Q64_ONE - 0 = 2 * Q64_ONE
   fees = (2 * Q64_ONE * 250) >> 64 = 500 tokens
```

---

## 5. Swap Math

### 5.1 Single-Bin Swap

For a swap of `amount_in` at bin price `p` (Q64.64):

**X to Y (selling X, buying Y):**
```
amount_y_out = min(amount_in * p >> 64, bin.liquidity_y)
if bin fully drained:
    amount_x_consumed = bin.liquidity_y / p    (inverse price)
else:
    amount_x_consumed = amount_in
```

**Y to X (selling Y, buying X):**
```
amount_x_out = min(amount_in / p, bin.liquidity_x)
if bin fully drained:
    amount_y_consumed = bin.liquidity_x * p >> 64
else:
    amount_y_consumed = amount_in
```

### 5.2 Cross-Bin Swap

When a single bin cannot fill the entire order:

```
remaining = amount_in
total_out = 0

while remaining > 0:
    bin = get_active_bin()
    price = get_price(active_bin_id)

    fee = remaining * total_fee_bps / 10000
    remaining_after_fee = remaining - fee
    update_fee_accumulators(fee)

    (out, consumed) = compute_swap_amount(remaining_after_fee, bin, price, direction)
    total_out += out
    remaining -= consumed + fee

    if bin is drained:
        clear_tickmap_bit(active_bin_id)
        active_bin_id = next_active_bin(direction)
        if no next bin: break

assert total_out >= min_amount_out
```

### 5.3 Fee Deduction

Fees are deducted from the input amount before computing the swap:

```
lp_fee = amount * lp_fee_bps / 10000
protocol_fee = amount * protocol_fee_bps / 10000
amount_for_swap = amount - lp_fee - protocol_fee
```

The LP fee is distributed via fee growth accumulators. The protocol fee is added to `PoolState.protocol_fees_x/y`.
