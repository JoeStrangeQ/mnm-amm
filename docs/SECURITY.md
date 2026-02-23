# MnM — Security Model

## 1. Account Validation

### 1.1 PDA Verification

All program-owned accounts are Program Derived Addresses (PDAs). Anchor's `#[account]` constraints verify PDA derivation on every instruction:

- **PoolState:** `["pool", token_mint_x, token_mint_y, &bin_step.to_le_bytes()]` — uniquely binds a pool to its token pair and bin step.
- **BinArray:** `["bin_array", pool.key(), &index.to_le_bytes()]` — prevents cross-pool substitution.
- **TickMap:** `["tick_map", pool.key()]` — one per pool.
- **Position:** `["position", pool.key(), owner.key(), &lower_bin_id.to_le_bytes()]` — binds to owner, pool, and range.
- **Token Vaults:** `["vault_x/y", pool.key()]` — only the program can sign transfers.

### 1.2 Signer Checks

| Instruction | Required Signer |
|------------|-----------------|
| `initialize_pool` | Authority (becomes pool admin) |
| `add_liquidity`, `remove_liquidity`, `claim_fees` | Position owner |
| `swap` | User (source of input tokens) |
| `move_liquidity`, `set_shift_mode` | Position owner |
| `pause/unpause_pool`, `claim_protocol_fees`, `configure_shift`, `reconcile_pool` | Pool authority |
| `close_position` | Position owner |
| `close_pool`, `close_vaults` | Pool authority |
| `close_bin_array`, `close_tick_map` | Pool authority or deploy authority |
| `migrate_bin_array` | Pool authority |

### 1.3 Account Ownership

Anchor verifies program ownership of `#[account]` accounts. Token accounts are verified as owned by the SPL Token or Token-2022 program (via `InterfaceAccount`). Token programs passed to each instruction are validated against the pool's recorded `token_program_x/y`.

---

## 2. Arithmetic Safety

### 2.1 Overflow Protection

Release builds enable overflow checks:

```toml
[profile.release]
overflow-checks = true
```

Standard arithmetic (`+`, `-`, `*`) panics on overflow. Explicit wrapping is used only for fee growth accumulators (`wrapping_add`/`wrapping_sub`). Saturating arithmetic (`saturating_add`/`saturating_sub`) is used where overflow should clamp rather than fail.

### 2.2 Q64.64 Safety

- **Multiplication:** Split into u64 halves with `saturating_add` and `checked_shl`. Overflow saturates; downstream slippage checks prevent loss.
- **Division:** Split algorithm handles numerators ≥ 2^64. Division by zero returns `u128::MAX` (saturation).
- **Fee calculation:** Intermediate multiplication in u128 (u64 × u16 fits comfortably).

### 2.3 Ceiling Fee Division

```rust
fee = (amount as u128 * fee_bps as u128 + 9999) / 10000
```

Ensures minimum 1 unit fee on any non-zero swap, preventing dust-swap fee evasion.

---

## 3. Slippage Protection

### 3.1 Minimum Output

`swap` enforces `total_out >= min_amount_out` after all bin crossings. Prevents sandwich attacks and excessive slippage.

### 3.2 Maximum Bin Crossings

Swaps are bounded to 4 bin crossings. This:
- Prevents CU exhaustion from adversarial liquidity distributions
- Gives predictable execution cost
- Fails cleanly with `MaxCrossingsExceeded`

### 3.3 Token-2022 Transfer Fees

Swap math uses the post-transfer-fee amount as effective input, ensuring vault accounting stays consistent with actual balances.

---

## 4. Fee Extraction Resistance

### 4.1 Proportional Distribution

Fees distribute proportional to `position_shares / total_bin_liquidity`. An attacker adding minimal liquidity captures only their proportional share.

### 4.2 Flash Loan Defense

Adding liquidity, swapping, and claiming fees require separate instructions with distinct signers and state dependencies. Atomic fee extraction within a single transaction is not feasible.

### 4.3 Per-Bin Fee Settlement

Fees are settled before any liquidity modification (add, remove, move). This prevents manipulation where an LP adds liquidity just before a fee event and removes it just after.

### 4.4 Multi-LP Fairness (total_shares)

The `total_shares` field on each bin ensures withdrawals are proportional. When swaps change a bin's X/Y composition, all LPs share the change proportionally to their shares — no LP can be diluted by another's deposit timing.

---

## 5. Reentrancy Considerations

### 5.1 CPI Surface

MnM's CPI is limited to SPL Token / Token-2022 `transfer` and `close_account` instructions. No other programs are invoked.

### 5.2 Checks-Effects-Interactions

All state mutations occur **before** CPI token transfers. Transaction rollback on CPI failure ensures atomicity.

---

## 6. Access Control

### 6.1 Pool Authority

Set at initialization, cannot be changed. Authority-gated operations:
- Pause/unpause pool
- Claim protocol fees
- Configure shift parameters
- Reconcile pool totals
- Close pool and vaults

### 6.2 Deploy Authority

A hardcoded program constant. Allowed to close bin arrays and tick maps (for cleanup of deprecated accounts). Does not have pool management powers.

### 6.3 Position Ownership

PDA derivation includes the owner pubkey. Only the owner can modify their position.

### 6.4 Emergency Pause

When paused:
- **Blocked:** `add_liquidity`, `swap`, `move_liquidity`
- **Allowed:** `remove_liquidity`, `claim_fees`

Asymmetric design ensures LPs can always exit.

---

## 7. Input Validation

| Check | Constraint |
|-------|-----------|
| Bin step | 1 ≤ `bin_step` ≤ 500 |
| Fee bounds | Each < 1000 bps, combined ≤ 10000 bps |
| Token pair | `mint_x ≠ mint_y` |
| Active bin | Within safe range for given bin_step |
| Position bins | ≤ 64 bins, within BinArray range |
| Move operations | ≤ 10 pairs, lengths match |
| Shift mode | 0–3 |
| Vector lengths | `bin_ids.len() == amounts.len()` for remove/move |

---

## 8. Denial of Service Resistance

### 8.1 Bounded Computation

All operations have deterministic compute costs:
- Fixed account sizes (zero-copy, no deserialization overhead)
- Bounded loop iterations (max 64 bins per position, max 4 crossings per swap, max 10 moves)
- O(1) bitmap operations per 64-bit word

### 8.2 Fixed Account Sizes

No dynamic resizing or reallocation. Account sizes are known at initialization.

### 8.3 TickMap Spam Resistance

Even with many active bins, swap cost is bounded by max crossings (4), not total active bins.

---

## 9. Upgrade and Migration

### 9.1 Reserved Fields

All account types include reserved byte arrays (40–64 bytes) for forward-compatible upgrades without reallocation.

### 9.2 Schema Migration

`migrate_bin_array` handles layout upgrades (e.g., adding `total_shares` field). Rejects already-migrated accounts with `AlreadyInitialized`.

### 9.3 Program Upgrades

The program is deployed as upgradeable. Upgrade authority should be transferred to a multisig for mainnet deployments and eventually renounced once stable.
