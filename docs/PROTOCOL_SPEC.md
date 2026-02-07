# Velocity AMM -- Protocol Specification

## 1. Overview

Velocity is a bin-based concentrated liquidity AMM on Solana. Liquidity is deposited into discrete price bins. Each bin holds reserves of token X and token Y at a fixed price. Swaps traverse bins from the active bin outward, consuming liquidity at each price point. The `move_liquidity` instruction enables dynamic bin shifting, allowing liquidity to follow price.

**Program ID:** `AZT6LbAaaGMZsr7WXVGey5NuNskZzqjuzp66S5fFfdMo`

---

## 2. Bin-Based Concentrated Liquidity

### 2.1 Price Model

Each bin has a unique integer ID. The price of bin `i` relative to the base pair is:

```
price(i) = (1 + binStep / 10000) ^ i
```

where `binStep` is a pool parameter in basis points (e.g., `binStep = 10` means 0.10% spacing between adjacent bins).

- Bin 0 has price 1.0 (the reference point).
- Positive bin IDs have prices > 1.0 (token X is more expensive).
- Negative bin IDs have prices < 1.0 (token X is cheaper).

### 2.2 Active Bin

The **active bin** (`PoolState.active_bin_id`) is the bin at the current market price. It is the only bin that may hold both token X and token Y simultaneously.

- Bins with `id > active_bin_id` hold only token X.
- Bins with `id < active_bin_id` hold only token Y.

When a swap exhausts the liquidity in the active bin, the active bin shifts to the next bin with liquidity (located via the TickMap bitmap).

### 2.3 Bin Storage

Bins are grouped into **BinArray** accounts, each holding 70 contiguous bins. A bin at global `bin_id` maps to:

```
array_index = bin_id.div_euclid(70)
inner_index = bin_id.rem_euclid(70)
```

---

## 3. Account Layouts

All accounts use `#[account(zero_copy)]` with `#[repr(C)]` for deterministic layout. Every field is explicitly padded to maintain 8-byte alignment.

### 3.1 PoolState (376 bytes)

| Offset | Field | Type | Size | Description |
|--------|-------|------|------|-------------|
| 0 | `authority` | Pubkey | 32 | Pool creator / admin |
| 32 | `token_mint_x` | Pubkey | 32 | Token X mint address |
| 64 | `token_mint_y` | Pubkey | 32 | Token Y mint address |
| 96 | `token_vault_x` | Pubkey | 32 | Pool vault for token X |
| 128 | `token_vault_y` | Pubkey | 32 | Pool vault for token Y |
| 160 | `active_bin_id` | i32 | 4 | Current active bin (determines price) |
| 164 | `bin_step` | u16 | 2 | Basis points between bin prices |
| 166 | `protocol_fee_bps` | u16 | 2 | Protocol fee in basis points |
| 168 | `lp_fee_bps` | u16 | 2 | LP fee in basis points |
| 170 | `_padding1` | [u8; 6] | 6 | Alignment to 8-byte boundary |
| 176 | `total_liquidity_x` | u64 | 8 | Total X across all bins |
| 184 | `total_liquidity_y` | u64 | 8 | Total Y across all bins |
| 192 | `fee_growth_global_x` | u128 | 16 | Global fee accumulator X (Q64.64) |
| 208 | `fee_growth_global_y` | u128 | 16 | Global fee accumulator Y (Q64.64) |
| 224 | `protocol_fees_x` | u64 | 8 | Accumulated protocol fees X |
| 232 | `protocol_fees_y` | u64 | 8 | Accumulated protocol fees Y |
| 240 | `is_paused` | u8 | 1 | Emergency pause flag (0=active, 1=paused) |
| 241 | `bump` | u8 | 1 | PDA bump seed |
| 242 | `_padding2` | [u8; 6] | 6 | Alignment to 8-byte boundary |
| 248 | `_reserved` | [u8; 128] | 128 | Reserved for future upgrades |

### 3.2 BinArray (3,464 bytes)

| Offset | Field | Type | Size | Description |
|--------|-------|------|------|-------------|
| 0 | `pool` | Pubkey | 32 | Pool this array belongs to |
| 32 | `index` | i32 | 4 | Array index (`bin_id.div_euclid(70)`) |
| 36 | `bump` | u8 | 1 | PDA bump seed |
| 37 | `_padding` | [u8; 3] | 3 | Alignment to 8-byte boundary |
| 40 | `bins` | [Bin; 70] | 3,360 | 70 contiguous bins |
| 3400 | `_reserved` | [u8; 64] | 64 | Reserved for future use |

**Bin struct (48 bytes):**

| Offset | Field | Type | Size | Description |
|--------|-------|------|------|-------------|
| 0 | `liquidity_x` | u64 | 8 | Token X liquidity in this bin |
| 8 | `liquidity_y` | u64 | 8 | Token Y liquidity in this bin |
| 16 | `fee_growth_x` | u128 | 16 | Per-bin fee growth X (Q64.64) |
| 32 | `fee_growth_y` | u128 | 16 | Per-bin fee growth Y (Q64.64) |

### 3.3 TickMap (216 bytes)

| Offset | Field | Type | Size | Description |
|--------|-------|------|------|-------------|
| 0 | `pool` | Pubkey | 32 | Pool this tick map belongs to |
| 32 | `bitmap` | [u64; 14] | 112 | Active-bin bitmap (896 bits) |
| 144 | `bump` | u8 | 1 | PDA bump seed |
| 145 | `_padding` | [u8; 7] | 7 | Alignment to 8-byte boundary |
| 152 | `_reserved` | [u8; 64] | 64 | Reserved for future use |

### 3.4 Position (752 bytes)

| Offset | Field | Type | Size | Description |
|--------|-------|------|------|-------------|
| 0 | `owner` | Pubkey | 32 | Position owner |
| 32 | `pool` | Pubkey | 32 | Pool this position belongs to |
| 64 | `lower_bin_id` | i32 | 4 | Lower bound bin ID (inclusive) |
| 68 | `upper_bin_id` | i32 | 4 | Upper bound bin ID (inclusive) |
| 72 | `liquidity_shares` | [u64; 70] | 560 | Per-bin liquidity shares |
| 632 | `fee_growth_inside_x` | u128 | 16 | Fee growth X checkpoint (Q64.64) |
| 648 | `fee_growth_inside_y` | u128 | 16 | Fee growth Y checkpoint (Q64.64) |
| 664 | `fees_owed_x` | u64 | 8 | Unclaimed fees X |
| 672 | `fees_owed_y` | u64 | 8 | Unclaimed fees Y |
| 680 | `bump` | u8 | 1 | PDA bump seed |
| 681 | `_padding` | [u8; 7] | 7 | Alignment to 8-byte boundary |
| 688 | `_reserved` | [u8; 64] | 64 | Reserved for future use |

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

## 5. Instruction Specifications

### 5.1 `initialize_pool`

Creates a new liquidity pool.

**Parameters:**
- `bin_step: u16` -- Basis points between bin prices (1-500)
- `active_bin_id: i32` -- Initial active bin
- `protocol_fee_bps: u16` -- Protocol fee (max 1000 bps = 10%)
- `lp_fee_bps: u16` -- LP fee (max 1000 bps = 10%)

**Accounts:**
- `authority` (signer, mut) -- Pool creator
- `pool` (init, zero_copy) -- PoolState PDA
- `tick_map` (init, zero_copy) -- TickMap PDA
- `token_mint_x` -- Token X mint
- `token_mint_y` -- Token Y mint
- `token_vault_x` (init) -- Pool vault X (token account PDA)
- `token_vault_y` (init) -- Pool vault Y (token account PDA)
- `system_program`
- `token_program`
- `rent`

**Validation:**
- `bin_step` must be in [1, 500]
- `protocol_fee_bps + lp_fee_bps` must not exceed 1000 bps
- `token_mint_x != token_mint_y`

**State Changes:**
- Initializes PoolState with given parameters
- Initializes empty TickMap
- Creates token vault accounts

**Errors:** `InvalidBinStep`, `ExcessiveFee`, `InvalidTokenPair`

### 5.2 `add_liquidity`

Deposits tokens into specified bins.

**Parameters:**
- `liquidity_params: Vec<LiquidityParam>` -- Per-bin deposit amounts
  - `LiquidityParam { bin_id: i32, amount_x: u64, amount_y: u64 }`

**Accounts:**
- `owner` (signer, mut) -- Liquidity provider
- `pool` (mut, zero_copy) -- PoolState
- `position` (init_if_needed, zero_copy) -- Position PDA
- `bin_array` (mut, zero_copy) -- BinArray containing target bins
- `tick_map` (mut, zero_copy) -- TickMap
- `user_token_x` (mut) -- User's token X account
- `user_token_y` (mut) -- User's token Y account
- `token_vault_x` (mut)
- `token_vault_y` (mut)
- `token_program`

**Validation:**
- Pool is not paused
- Number of bins does not exceed `MAX_BINS_PER_POSITION` (70)
- Each `bin_id` falls within a valid range

**State Changes:**
- Updates `Bin.liquidity_x` and `Bin.liquidity_y` for each target bin
- Sets corresponding TickMap bits for non-empty bins
- Updates `Position.liquidity_shares`
- Checkpoints fee growth in the position
- Transfers tokens from user to vaults

**Errors:** `PoolPaused`, `MaxBinsExceeded`, `BinIndexOutOfRange`

### 5.3 `swap`

Executes a swap through the pool.

**Parameters:**
- `amount_in: u64` -- Input token amount
- `min_amount_out: u64` -- Minimum output (slippage protection)
- `swap_x_to_y: bool` -- Direction (true = sell X buy Y, false = sell Y buy X)

**Accounts:**
- `user` (signer, mut)
- `pool` (mut, zero_copy) -- PoolState
- `bin_array` (mut, zero_copy) -- BinArray(s) being traversed
- `tick_map` (zero_copy) -- TickMap for bin traversal
- `user_token_in` (mut) -- User's input token account
- `user_token_out` (mut) -- User's output token account
- `token_vault_x` (mut)
- `token_vault_y` (mut)
- `token_program`

**Execution:**
1. Start at the active bin
2. Compute the bin price: `price = (1 + binStep/10000) ^ activeBinId`
3. Compute swap amounts for the current bin (capped by available liquidity)
4. Deduct fees (LP fee + protocol fee) from input amount
5. Update fee growth accumulators for the bin
6. If input remains, advance to the next active bin via TickMap
7. Repeat until input is consumed or no more active bins
8. Update `active_bin_id` to the last bin touched
9. Verify `total_out >= min_amount_out`
10. Transfer tokens

**State Changes:**
- Updates bin liquidity (X increases, Y decreases for X->Y; reverse for Y->X)
- Updates global fee growth accumulators
- Updates protocol fee accumulators
- May shift `active_bin_id`
- Clears TickMap bits for bins drained to zero

**Errors:** `PoolPaused`, `SlippageExceeded`, `SwapAmountTooSmall`, `MaxCrossingsExceeded`

### 5.4 `remove_liquidity`

Withdraws tokens from a position.

**Parameters:**
- `bin_ids: Vec<i32>` -- Bins to withdraw from
- `amounts: Vec<u64>` -- Liquidity share amounts to remove per bin

**Accounts:**
- `owner` (signer, mut) -- Position owner
- `pool` (mut, zero_copy)
- `position` (mut, zero_copy)
- `bin_array` (mut, zero_copy)
- `tick_map` (mut, zero_copy)
- `user_token_x` (mut)
- `user_token_y` (mut)
- `token_vault_x` (mut)
- `token_vault_y` (mut)
- `token_program`

**Validation:**
- `bin_ids.len() == amounts.len()`
- Caller is the position owner
- Each bin has sufficient liquidity shares in the position

**State Changes:**
- Reduces `Bin.liquidity_x` / `Bin.liquidity_y` proportional to shares removed
- Reduces `Position.liquidity_shares` for each bin
- Clears TickMap bits for bins that become empty
- Claims pending fees before withdrawal (checkpoint update)
- Transfers tokens from vaults to user

**Errors:** `Unauthorized`, `EmptyPosition`, `InsufficientLiquidity`, `MismatchedBinCounts`

### 5.5 `claim_fees`

Collects accumulated trading fees.

**Accounts:**
- `owner` (signer, mut)
- `pool` (mut, zero_copy)
- `position` (mut, zero_copy)
- `user_token_x` (mut)
- `user_token_y` (mut)
- `token_vault_x` (mut)
- `token_vault_y` (mut)
- `token_program`

**Execution:**
1. Compute fees owed: `(fee_growth_current - fee_growth_checkpoint) * liquidity >> 64`
2. Add to `fees_owed_x` / `fees_owed_y`
3. Update fee growth checkpoint to current
4. Transfer accumulated fees from vaults to user
5. Reset `fees_owed_x` / `fees_owed_y` to zero

**State Changes:**
- Updates `Position.fee_growth_inside_x` / `fee_growth_inside_y` checkpoints
- Resets `Position.fees_owed_x` / `fees_owed_y`
- Transfers tokens from vaults to user

**Errors:** `Unauthorized`, `EmptyPosition`

### 5.6 `move_liquidity`

Shifts liquidity between bins (the dynamic bin shifting engine).

**Parameters:**
- `source_bins: Vec<i32>` -- Bins to move liquidity from
- `dest_bins: Vec<i32>` -- Bins to move liquidity to
- `amounts: Vec<u64>` -- Liquidity amounts to move

**Validation:**
- `source_bins.len() == dest_bins.len() == amounts.len()`
- Caller is the position owner (or authorized operator)
- Source bins have sufficient liquidity

**State Changes:**
- Reduces liquidity in source bins
- Increases liquidity in destination bins
- Updates TickMap bits (clear empty sources, set non-empty destinations)
- Updates position liquidity shares accordingly

**Errors:** `Unauthorized`, `MismatchedBinCounts`, `InsufficientLiquidity`, `BinIndexOutOfRange`

---

## 6. Fee Model

### 6.1 Fee Structure

Each swap incurs two fees deducted from the input amount:

- **LP Fee** (`lp_fee_bps`): Distributed to liquidity providers via fee growth accumulators
- **Protocol Fee** (`protocol_fee_bps`): Accumulated in `PoolState.protocol_fees_x/y` for protocol revenue

```
fee = amount_in * fee_bps / 10000
amount_after_fee = amount_in - lp_fee - protocol_fee
```

### 6.2 Fee Growth Accumulators

Fee distribution uses Q64.64 fixed-point growth accumulators (same pattern as Uniswap V3):

```
fee_growth_global += (fee_amount << 64) / total_liquidity
```

Positions checkpoint the global accumulator on creation and on every update. Owed fees are:

```
fees_owed = (fee_growth_current - fee_growth_checkpoint) * position_liquidity >> 64
```

Wrapping arithmetic (`wrapping_add`, `wrapping_sub`) handles u128 overflow gracefully.

---

## 7. Dynamic Bin Shifting

The `move_liquidity` instruction is the core of Velocity's Maverick-style engine. It allows liquidity to be repositioned across bins without withdrawing and redepositing.

**Use cases:**
- Follow-price strategies: shift liquidity to track the active bin
- Range rebalancing: redistribute concentration after volatility
- Keeper-driven automation: off-chain bots call `move_liquidity` based on market signals

The instruction is permissioned (only the position owner or an authorized delegate can invoke it), preventing unauthorized manipulation of LP positions.

---

## 8. Invariants

The following invariants must hold at all times:

1. **Conservation of tokens:** Sum of all bin liquidity equals vault balance minus unclaimed protocol fees.
2. **Active bin correctness:** If `active_bin_id = k`, then bin `k` may hold both X and Y. All bins with `id > k` hold only X. All bins with `id < k` hold only Y.
3. **TickMap consistency:** A bit in the TickMap is set if and only if the corresponding bin has non-zero liquidity (X + Y > 0).
4. **Position bounds:** `position.lower_bin_id <= position.upper_bin_id` and the range spans at most 70 bins.
5. **Fee accumulator monotonicity:** Global fee growth accumulators only increase (modulo wrapping).
6. **No liquidity from nothing:** `remove_liquidity` and `claim_fees` can never extract more tokens than were deposited plus earned fees.
7. **PDA uniqueness:** Each pool, bin array, tick map, and position has a unique PDA derived from its seeds.
8. **Pause enforcement:** When `is_paused = 1`, all mutating instructions except admin operations must fail.
