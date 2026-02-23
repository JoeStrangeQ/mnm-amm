# MnM — Protocol Specification

## 1. Overview

MnM is a bin-based concentrated liquidity AMM on Solana with dynamic bin shifting. Liquidity is deposited into discrete price bins. Each bin holds reserves of token X and token Y at a fixed price. Swaps traverse bins from the active bin outward, consuming liquidity at each price point. Dynamic Bin Shifting moves opt-in liquidity to follow the market price automatically during swaps.

**Program ID (Mainnet):** `MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5`

---

## 2. Bin-Based Concentrated Liquidity

### 2.1 Price Model

Each bin has a unique integer ID. The price of bin `i` is:

```
price(i) = (1 + binStep / 10000) ^ i
```

where `binStep` is a pool parameter in basis points (e.g., `binStep = 10` means 0.10% spacing).

- Bin 0 has price 1.0
- Positive bin IDs have prices > 1.0
- Negative bin IDs have prices < 1.0

### 2.2 Active Bin

The **active bin** (`PoolState.active_bin_id`) is the current market price. It may hold both token X and token Y. Bins above it hold only X (asks); bins below hold only Y (bids).

When a swap exhausts the active bin, it shifts to the next bin with liquidity via bitmap lookup.

### 2.3 Bin Storage

Bins are grouped into **BinArray** accounts of 64 contiguous bins:

```
array_index = bin_id.div_euclid(64)
inner_index = bin_id.rem_euclid(64)
```

---

## 3. Account Layouts

All accounts use `#[account(zero_copy)]` with `#[repr(C)]` for deterministic layout.

### 3.1 PoolState (376 bytes)

| Offset | Field | Type | Size | Description |
|--------|-------|------|------|-------------|
| 0 | `authority` | Pubkey | 32 | Pool creator / admin |
| 32 | `token_mint_x` | Pubkey | 32 | Token X mint |
| 64 | `token_mint_y` | Pubkey | 32 | Token Y mint |
| 96 | `token_vault_x` | Pubkey | 32 | Pool vault for token X |
| 128 | `token_vault_y` | Pubkey | 32 | Pool vault for token Y |
| 160 | `active_bin_id` | i32 | 4 | Current active bin |
| 164 | `bin_step` | u16 | 2 | Basis points between bin prices |
| 166 | `protocol_fee_bps` | u16 | 2 | Protocol fee in basis points |
| 168 | `lp_fee_bps` | u16 | 2 | LP fee in basis points |
| 170 | `_padding1` | [u8; 6] | 6 | Alignment |
| 176 | `total_liquidity_x` | u64 | 8 | Total X across all bins |
| 184 | `total_liquidity_y` | u64 | 8 | Total Y across all bins |
| 192 | `fee_growth_global_x` | u128 | 16 | Global fee accumulator X (Q64.64) |
| 208 | `fee_growth_global_y` | u128 | 16 | Global fee accumulator Y (Q64.64) |
| 224 | `protocol_fees_x` | u64 | 8 | Accumulated protocol fees X |
| 232 | `protocol_fees_y` | u64 | 8 | Accumulated protocol fees Y |
| 240 | `is_paused` | u8 | 1 | Emergency pause (0=active, 1=paused) |
| 241 | `bump` | u8 | 1 | PDA bump |
| 242 | `_padding2` | [u8; 6] | 6 | Alignment |
| 248 | `shift_enabled` | u8 | 1 | Shifting master switch |
| 249 | `shift_default_mode` | u8 | 1 | Default shift mode (0–3) |
| 250 | `max_shift_bins` | u8 | 1 | Max bins per shift |
| 251 | `_shift_padding` | [u8; 5] | 5 | Alignment |
| 256 | `shift_cooldown_slots` | u64 | 8 | Min slots between shifts |
| 264 | `last_shift_slot` | u64 | 8 | Slot of last shift |
| 272 | `token_program_x` | Pubkey | 32 | Token program for mint X |
| 304 | `token_program_y` | Pubkey | 32 | Token program for mint Y |
| 336 | `_reserved` | [u8; 40] | 40 | Reserved for future use |

### 3.2 BinArray (5,224 bytes)

| Offset | Field | Type | Size | Description |
|--------|-------|------|------|-------------|
| 0 | `pool` | Pubkey | 32 | Pool reference |
| 32 | `index` | i32 | 4 | Array index |
| 36 | `bump` | u8 | 1 | PDA bump |
| 37 | `_padding` | [u8; 3] | 3 | Alignment |
| 40 | `bins` | [Bin; 64] | 5120 | 64 bins |
| 5160 | `active_bins` | u64 | 8 | Per-array active-bin bitmap |
| 5168 | `_reserved` | [u8; 56] | 56 | Reserved |

**Bin (80 bytes):**

| Offset | Field | Type | Size | Description |
|--------|-------|------|------|-------------|
| 0 | `liquidity_x` | u64 | 8 | Token X liquidity |
| 8 | `liquidity_y` | u64 | 8 | Token Y liquidity |
| 16 | `fee_growth_x` | u128 | 16 | Per-bin fee growth X (Q64.64) |
| 32 | `fee_growth_y` | u128 | 16 | Per-bin fee growth Y (Q64.64) |
| 48 | `shift_liquidity_x` | u64 | 8 | Shiftable token X |
| 56 | `shift_liquidity_y` | u64 | 8 | Shiftable token Y |
| 64 | `total_shares` | u64 | 8 | Total LP shares in this bin |
| 72 | `_bin_reserved` | u64 | 8 | Reserved |

### 3.3 TickMap (216 bytes)

| Offset | Field | Type | Size | Description |
|--------|-------|------|------|-------------|
| 0 | `pool` | Pubkey | 32 | Pool reference |
| 32 | `bitmap` | [u64; 14] | 112 | Active-bin bitmap (896 bits) |
| 144 | `bump` | u8 | 1 | PDA bump |
| 145 | `_padding` | [u8; 7] | 7 | Alignment |
| 152 | `_reserved` | [u8; 64] | 64 | Reserved |

### 3.4 Position (3,168 bytes)

| Offset | Field | Type | Size | Description |
|--------|-------|------|------|-------------|
| 0 | `owner` | Pubkey | 32 | Position owner |
| 32 | `pool` | Pubkey | 32 | Pool reference |
| 64 | `lower_bin_id` | i32 | 4 | Lower bound (inclusive) |
| 68 | `upper_bin_id` | i32 | 4 | Upper bound (inclusive) |
| 72 | `liquidity_x` | [u64; 64] | 512 | Per-bin token X deposits |
| 584 | `liquidity_y` | [u64; 64] | 512 | Per-bin token Y deposits |
| 1096 | `fee_checkpoint_x` | [u128; 64] | 1024 | Per-bin fee X checkpoints (Q64.64) |
| 2120 | `fee_checkpoint_y` | [u128; 64] | 1024 | Per-bin fee Y checkpoints (Q64.64) |
| 3144 | `fees_owed_x` | u64 | 8 | Unclaimed fees X |
| 3152 | `fees_owed_y` | u64 | 8 | Unclaimed fees Y |
| 3160 | `bump` | u8 | 1 | PDA bump |
| 3161 | `shift_mode` | u8 | 1 | 0=static, 1=right, 2=left, 3=both |
| 3162 | `_padding` | [u8; 6] | 6 | Alignment |

---

## 4. PDA Derivation

| Account | Seeds |
|---------|-------|
| PoolState | `["pool", token_mint_x, token_mint_y, &bin_step.to_le_bytes()]` |
| BinArray | `["bin_array", pool.key(), &index.to_le_bytes()]` |
| TickMap | `["tick_map", pool.key()]` |
| Position | `["position", pool.key(), owner.key(), &lower_bin_id.to_le_bytes()]` |
| Token Vault X | `["vault_x", pool.key()]` |
| Token Vault Y | `["vault_y", pool.key()]` |

---

## 5. Full Instruction Set

### 5.1 Pool Initialization

#### `initialize_pool(bin_step, active_bin_id, protocol_fee_bps, lp_fee_bps)`

Creates a new pool. Validates `bin_step` ∈ [1, 500], individual fees < 1000 bps, total ≤ 10000 bps, mints are distinct, active_bin_id within safe range. Supports Token-2022 via separate token_program_x/y accounts.

#### `initialize_tick_map()`

Creates the TickMap for a pool. Called after `initialize_pool`.

#### `initialize_vaults()`

Creates PDA-controlled token vault accounts for both tokens.

#### `initialize_bin_array(index)`

Creates a BinArray for the given array index. Anyone can call this.

#### `initialize_position(lower_bin_id)`

Creates a Position PDA for the caller with the specified lower bound.

### 5.2 Liquidity Management

#### `add_liquidity(liquidity_params: Vec<LiquidityParam>)`

Deposits tokens into bins. Each `LiquidityParam` specifies `{bin_id, amount_x, amount_y}`. Settles pending per-bin fees before modifying liquidity. Updates `total_shares`. Adds to `shift_liquidity` if position's shift_mode ≠ 0. Transfers tokens from user to vaults. Max 64 bins per call.

#### `remove_liquidity(bin_ids: Vec<i32>, amounts: Vec<u64>)`

Withdraws proportional tokens based on share amounts. Settles pending fees. Clears bitmap bits for emptied bins. Updates `total_shares`.

#### `move_liquidity(source_bins, dest_bins, amounts: Vec<u64>)`

Moves liquidity between bins within the same BinArray. Max 10 pairs per call. Settles per-bin fees on both source and destination. Maintains shift liquidity proportions. Subject to shift cooldown.

### 5.3 Swaps

#### `swap(amount_in, min_amount_out, swap_x_to_y)`

Executes a swap. Traverses bins starting at active_bin_id, max 4 crossings. Fees computed per-bin with ceiling division. Handles Token-2022 transfer fees (swap math uses post-fee amount). Dynamic shifting occurs on bin crossings when shift-eligible liquidity exists and cooldown has expired. Updates active_bin_id.

### 5.4 Fee Collection

#### `claim_fees()`

Collects accumulated LP trading fees. Iterates position bins, computes owed fees from per-bin growth deltas, resets checkpoints, transfers tokens.

#### `claim_protocol_fees()` *(authority only)*

Withdraws accumulated protocol fees from pool to authority's token accounts.

### 5.5 Shift Configuration

#### `set_shift_mode(mode: u8)`

Sets position shift mode (0–3). Updates bin-level `shift_liquidity` tracking when transitioning between static and shift modes.

#### `configure_shift(shift_enabled, shift_default_mode, max_shift_bins, shift_cooldown_slots)` *(authority only)*

Configures pool-level shift parameters.

### 5.6 Admin Operations

#### `pause_pool()` / `unpause_pool()` *(authority only)*

Toggles the pool's pause flag. When paused: `add_liquidity`, `swap`, `move_liquidity` are blocked. `remove_liquidity` and `claim_fees` remain available.

#### `reconcile_pool()` *(authority only)*

Recalculates `total_liquidity_x/y` by summing actual bin contents in a provided BinArray. Sets pool totals to the computed sum. Used for correcting accumulated drift.

#### `migrate_bin_array()` *(authority only)*

Migrates a BinArray to the updated layout with per-bin `total_shares`. One-time operation; rejects with `AlreadyInitialized` if already migrated.

### 5.7 Account Closure

#### `close_position()` *(owner only)*

Closes an empty position. All shares and owed fees must be zero. Returns rent to owner.

#### `close_bin_array()` *(authority or deploy authority)*

Closes an empty BinArray. All 64 bins must have zero liquidity and zero total_shares. Returns rent.

#### `close_tick_map()` *(authority or deploy authority)*

Closes a TickMap. Returns rent.

#### `close_vaults()` *(authority only)*

Closes both token vault accounts via CPI. Vaults must be empty. Pool must still exist for PDA signing.

#### `close_pool()` *(authority only)*

Closes an empty PoolState. Requires zero liquidity, zero protocol fees, and empty vaults. Returns rent.

---

## 6. Fee Model

### 6.1 Fee Structure

Each swap incurs two fees deducted from input:

- **LP Fee** (`lp_fee_bps`): Distributed to LPs via per-bin fee growth accumulators
- **Protocol Fee** (`protocol_fee_bps`): Accumulated in `PoolState.protocol_fees_x/y`

### 6.2 Ceiling Division

```
fee = ceil(amount × fee_bps / 10000) = (amount × fee_bps + 9999) / 10000
```

Ensures minimum 1 unit fee on any non-zero swap, preventing dust-swap fee evasion.

### 6.3 Fee Growth Accumulators

Per-bin Q64.64 fixed-point accumulators:

```
delta = (fee_amount << 64) / total_bin_liquidity
bin.fee_growth += delta  (wrapping_add)
```

Position fee computation:

```
fees = (bin.fee_growth - position.checkpoint).wrapping_sub() × shares >> 64
```

---

## 7. Dynamic Bin Shifting

When a swap exhausts the active bin:

1. Next active bin found via `active_bins` bitmap
2. If shift cooldown has expired and shift_liquidity > 0 in the exhausted bin:
   - All shift_liquidity is moved from old bin to new bin
   - Both bins' liquidity and shift_liquidity are updated
   - Bitmap bits updated (clear old if empty, set new)
   - `last_shift_slot` recorded
3. Active bin ID advances

Shift liquidity during swaps inherits the bin's current shift ratio on the input side and decreases proportionally on the output side. Safety cap: `shift_liquidity ≤ liquidity` enforced after every swap.

---

## 8. Token-2022 Support

MnM natively supports Token-2022 mints. Each pool records `token_program_x` and `token_program_y` at creation, and all CPI token transfers use the correct program. Transfer fee extensions are handled: swap math operates on post-transfer-fee amounts to keep vault accounting consistent.

---

## 9. Invariants

1. **Conservation:** Sum of bin liquidity = vault balance − unclaimed protocol fees
2. **Active bin:** Bins above active hold only X; below hold only Y; active may hold both
3. **Bitmap consistency:** Bits set iff bin has non-zero liquidity
4. **Position bounds:** ≤ 64 bins per position, lower ≤ upper
5. **Fee monotonicity:** Global fee growth only increases (modulo wrapping)
6. **Shift cap:** `shift_liquidity_x ≤ liquidity_x` and `shift_liquidity_y ≤ liquidity_y` always
7. **PDA uniqueness:** Each account has a unique PDA from its seeds
8. **Pause enforcement:** Paused pools reject mutating operations except withdrawals and fee claims

---

## 10. Events

| Event | Emitted By | Fields |
|-------|-----------|--------|
| `PoolCreated` | `initialize_pool` | pool, authority, token_mint_x, token_mint_y, bin_step, active_bin_id |
| `LiquidityAdded` | `add_liquidity` | pool, position, owner, total_x, total_y, bin_count |
| `LiquidityRemoved` | `remove_liquidity` | pool, position, owner, total_x, total_y, bin_count |
| `LiquidityMoved` | `move_liquidity` | pool, position, owner, move_count |
| `SwapExecuted` | `swap` | pool, user, amount_in, amount_out, fee, swap_x_to_y, active_bin_id |
| `FeesClaimed` | `claim_fees` | pool, position, owner, fees_x, fees_y |
| `ProtocolFeesClaimed` | `claim_protocol_fees` | pool, authority, fees_x, fees_y |
| `PoolPaused` | `pause_pool` | pool, authority |
| `PoolUnpaused` | `unpause_pool` | pool, authority |
| `ShiftModeChanged` | `set_shift_mode` | pool, position, old_mode, new_mode |
| `PositionClosed` | `close_position` | pool, position, owner |
| `PoolClosed` | `close_pool` | pool, authority |
| `PoolReconciled` | `reconcile_pool` | pool, authority, old/new total_liquidity_x/y |
