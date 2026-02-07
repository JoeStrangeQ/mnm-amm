# Velocity AMM -- Security Model

## 1. Account Validation

### 1.1 PDA Verification

All program-owned accounts are Program Derived Addresses (PDAs). Anchor's `#[account]` constraints verify PDA derivation on every instruction:

- **PoolState:** Derived from `["pool", token_mint_x, token_mint_y, &bin_step.to_le_bytes()]`. Uniquely binds a pool to its token pair and bin step.
- **BinArray:** Derived from `["bin_array", pool.key(), &index.to_le_bytes()]`. Binds each array to its pool and index. A swap or liquidity instruction cannot substitute a BinArray from a different pool.
- **TickMap:** Derived from `["tick_map", pool.key()]`. One TickMap per pool.
- **Position:** Derived from `["position", pool.key(), owner.key(), &lower_bin_id.to_le_bytes()]`. Binds position to owner, pool, and range. Prevents an attacker from presenting another user's position.
- **Token Vaults:** Derived from `["vault_x/y", pool.key()]`. The pool's token vaults are PDA-controlled, ensuring only the program can sign transfers.

### 1.2 Signer Checks

- `initialize_pool`: Authority must sign (becomes pool admin).
- `add_liquidity`, `remove_liquidity`, `claim_fees`: Owner must sign and must match `Position.owner`.
- `swap`: User must sign as the source of input tokens.
- `move_liquidity`: Position owner (or authorized delegate) must sign.

### 1.3 Account Ownership

Anchor automatically verifies that accounts marked with `#[account]` are owned by the program. Token accounts are verified as owned by the SPL Token program.

---

## 2. Arithmetic Safety

### 2.1 Overflow Protection

The workspace `Cargo.toml` enables overflow checks in release builds:

```toml
[profile.release]
overflow-checks = true
```

This causes Rust arithmetic operations (`+`, `-`, `*`) to panic on overflow rather than wrapping silently. Explicit wrapping is used only where intended (fee growth accumulators via `wrapping_add` / `wrapping_sub`).

### 2.2 Q64.64 Multiplication

The `q64_mul` function splits u128 operands into two u64 halves and performs schoolbook multiplication. Potential overflow scenarios:

- **`lo_hi + hi_lo + carry`:** The sum of three u64 values fits in u128 (max 3 * (2^64 - 1) < 2^128).
- **`hi_hi << 64`:** Uses `checked_shl` with `unwrap_or(0)` saturation. If `hi_hi >= 2^64`, the shift would overflow, indicating the result exceeds the representable range. Saturation to 0 (combined with the `mid` addend) produces a bounded-but-incorrect result. Downstream slippage checks prevent this from causing loss.

### 2.3 Division by Zero

`q64_div` returns `u128::MAX` on division by zero rather than panicking. This saturates the result to the maximum representable value. In a swap context, an impossibly large price would fail the subsequent slippage check.

### 2.4 Fee Calculation

```rust
fee = (amount as u128 * fee_bps as u128) / 10000
```

The intermediate multiplication is performed in u128 to prevent overflow. `amount` (u64, max 2^64 - 1) times `fee_bps` (u16, max 65535) fits comfortably in u128.

---

## 3. Slippage Protection

### 3.1 Minimum Output Enforcement

The `swap` instruction requires `min_amount_out: u64`. After computing the total output across all bin crossings, the instruction verifies:

```rust
require!(total_out >= min_amount_out, VelocityError::SlippageExceeded);
```

This prevents sandwich attacks and front-running from extracting excessive value.

### 3.2 Maximum Bin Crossings

The swap loop is bounded by a maximum number of bin crossings. This:
- Prevents CU exhaustion from adversarial liquidity distributions
- Gives the user a predictable upper bound on execution cost
- Fails cleanly with `MaxCrossingsExceeded` rather than running out of compute

---

## 4. Fee Extraction Attacks

### 4.1 Fee Accumulator Manipulation

**Threat:** An attacker adds minimal liquidity, executes a large swap, and claims disproportionate fees.

**Mitigation:** Fees are distributed proportional to `position_liquidity / total_liquidity`. An attacker's fee share is bounded by their fractional contribution. Adding 1 unit of liquidity to a pool with 1,000,000 units captures only 1/1,000,000 of swap fees.

### 4.2 Flash Loan Fee Capture

**Threat:** An attacker uses a flash loan to add liquidity, trigger a swap, claim fees, and remove liquidity in one transaction.

**Mitigation:** Solana's transaction model and the program's instruction design require separate transactions for add_liquidity, swap, and claim_fees. A single transaction cannot atomically add liquidity, have someone else swap against it, and claim fees, because the swap would need to originate from a different user.

### 4.3 Protocol Fee Extraction

Protocol fees (`protocol_fees_x/y`) are accumulated in PoolState and can only be withdrawn by the pool authority. The authority key is set at initialization and cannot be changed (unless a future upgrade adds admin transfer).

---

## 5. Reentrancy Considerations

Solana's runtime is single-threaded per transaction, eliminating traditional reentrancy. However, cross-program invocation (CPI) can create reentrancy-like patterns.

### 5.1 CPI Surface

Velocity's CPI surface is limited to SPL Token `transfer` instructions for moving tokens between user accounts and pool vaults. The program does not invoke any other programs.

### 5.2 State Consistency

All state mutations are performed **before** CPI token transfers (checks-effects-interactions pattern). If a token transfer fails, the transaction rolls back entirely, including state mutations.

---

## 6. Access Control

### 6.1 Pool Authority

The `authority` field in PoolState is the admin key set at initialization. Authority-gated operations:
- Pause / unpause the pool (`is_paused` flag)
- Withdraw accumulated protocol fees
- Future: migrate or upgrade pool parameters

### 6.2 Position Ownership

Each Position PDA encodes the `owner` pubkey in its seeds. Instructions that modify positions verify `signer == position.owner`. This cannot be bypassed because:
- The PDA derivation includes the owner key
- Anchor's constraint system verifies seed derivation matches

### 6.3 Emergency Pause

The `is_paused` flag in PoolState allows the authority to halt all pool operations. When paused:
- `add_liquidity`, `swap`, `move_liquidity` reject with `PoolPaused`
- `remove_liquidity` and `claim_fees` remain available so LPs can exit

This asymmetric pause design ensures LPs are never locked in during an emergency.

---

## 7. Input Validation

### 7.1 Bin Step Bounds

```
1 <= bin_step <= 500
```

A bin step of 0 would make all bins the same price (degenerate). A bin step above 500 (5%) would create sparse, illiquid price coverage.

### 7.2 Fee Bounds

```
protocol_fee_bps + lp_fee_bps <= 1000  (10% maximum total fee)
```

Excessive fees are rejected at pool creation. Fees cannot be modified after initialization.

### 7.3 Bin Range Bounds

- Max 70 bins per position (`MAX_BINS_PER_POSITION`)
- Bin IDs must fall within TickMap range
- Array indices must be valid for BinArray lookup

### 7.4 Vector Length Matching

For `remove_liquidity` and `move_liquidity`, the lengths of `bin_ids`/`source_bins`/`dest_bins` and `amounts` must match. Mismatched lengths fail with `MismatchedBinCounts`.

---

## 8. Denial of Service Resistance

### 8.1 CU-Bounded Operations

All instructions have deterministic compute costs:
- Fixed account sizes (zero-copy, no variable-length deserialization)
- Bounded loop iterations (max 70 bins per position, max bin crossings per swap)
- O(1) bitmap operations (14-word bounded scan)

### 8.2 Account Size Limits

All accounts have fixed sizes declared at initialization. No dynamic resizing or reallocation is required.

### 8.3 TickMap Spam

An attacker could create many BinArray accounts with minimal liquidity to increase the TickMap's active-bit count. Swap cost is bounded by the maximum crossings limit, not by total active bins.

---

## 9. Upgrade and Migration

### 9.1 Reserved Fields

All account types include `_reserved` byte arrays (64-128 bytes) for forward-compatible upgrades without account reallocation.

### 9.2 Program Upgrades

The program is deployed as upgradeable (Anchor default). The upgrade authority should be:
- A multisig for mainnet deployments
- Eventually renounced (set to `None`) once the protocol is stable

### 9.3 Account Migration

If a future version changes account layouts, a migration instruction should:
1. Verify the old layout
2. Transform fields into the new layout using reserved space
3. Set a version byte to prevent double-migration
