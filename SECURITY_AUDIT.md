# MnM AMM Security Audit Report

**Program:** `MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5`  
**Date:** 2026-02-23  
**Auditor:** Automated security review (Claude)  
**Scope:** On-chain program, SDK, frontend, config/deployment, documentation  

---

## Summary: ADVISORY (PASS with findings)

The MnM AMM program is well-structured with proper use of Anchor constraints, PDA validation, signer checks, and overflow-safe arithmetic. No critical vulnerabilities were found. Several medium/low findings warrant attention, primarily around hardcoded RPC credentials and a potential economic edge case in reconcile_pool.

| Severity | Count |
|----------|-------|
| CRITICAL | 0     |
| HIGH     | 1     |
| MEDIUM   | 3     |
| LOW      | 3     |
| INFO     | 5     |

---

## Findings

### HIGH-01: Hardcoded RPC endpoint with API key in source code

**Files:**
- `mainnet/cmd/common.ts:25`
- `mainnet/cmd/demo-shift.ts:19`
- `mainnet/cmd/check-shift.ts:3`
- `mainnet/cmd/reconcile-bins.ts:6`
- `mainnet/cmd/force-close-legacy.ts:6`

**Description:** A paid RPCPool endpoint URL with embedded API key (`b2c7e0db-0000-472e-9b1d-87261a99acea`) is hardcoded as a fallback in multiple scripts. While `common.ts` reads from `MNM_RPC_URL` env var first, several scripts bypass `common.ts` and hardcode the URL directly.

**Impact:** Anyone with repo access can use this paid RPC endpoint, potentially burning rate limits or incurring costs. If the repo is ever public, this key is leaked.

**Recommendation:**
1. Remove all hardcoded RPC URLs with API keys
2. Make all scripts use `common.ts` which reads from `.env`
3. Rotate the RPCPool API key
4. Add `mainnet/cmd/*.ts` RPC URL patterns to a pre-commit hook check

---

### MEDIUM-01: `reconcile_pool` overwrites totals from a single BinArray

**File:** `programs/mnm-amm/src/instructions/reconcile_pool.rs:21-32`

**Description:** `reconcile_pool` sums liquidity from ONE bin_array and sets it as the pool's total liquidity. If a pool has multiple bin arrays, calling this with any single array would set `total_liquidity_x/y` to only that array's liquidity, losing track of liquidity in other arrays.

**Impact:** Authority-gated (requires pool authority signer), so not exploitable by external parties. However, an operational mistake could break pool accounting, causing `remove_liquidity` vault-balance caps to miscalculate or `close_pool` checks to incorrectly pass.

**Recommendation:** Either:
- Accept remaining accounts for ALL bin arrays and sum across them, OR
- Rename to `reconcile_bin_array` and add/subtract deltas instead of overwriting, OR
- Add documentation warning that this is only correct for single-bin-array pools

---

### MEDIUM-02: `remove_liquidity` allows withdrawal while pool is unpaused but doesn't validate token program match for mint

**File:** `programs/mnm-amm/src/instructions/remove_liquidity.rs`

**Description:** Unlike `add_liquidity` and `swap` which validate `token_program_x/y` against `pool.token_program_x/y`, `remove_liquidity` does not explicitly validate that the passed `token_program_x` and `token_program_y` match the pool's stored token programs. Anchor's `Interface<'info, TokenInterface>` accepts both Token and Token-2022. If the wrong token program is passed, the CPI `transfer_checked` would likely fail at the SPL level (wrong owner), but explicit validation is safer defense-in-depth.

**Recommendation:** Add token program validation constraints matching `add_liquidity`:
```rust
require!(ctx.accounts.token_program_x.key() == pool.token_program_x, MnmError::InvalidTokenProgram);
require!(ctx.accounts.token_program_y.key() == pool.token_program_y, MnmError::InvalidTokenProgram);
```

---

### MEDIUM-03: `claim_fees` missing token program validation

**File:** `programs/mnm-amm/src/instructions/claim_fees.rs`

**Description:** Same issue as MEDIUM-02. `claim_fees` accepts `token_program_x` and `token_program_y` but doesn't validate them against `pool.token_program_x/y`. The CPI would fail at SPL level if mismatched, but explicit checks are preferred.

**Recommendation:** Add explicit token program validation as in `add_liquidity`.

---

### LOW-01: `close_bin_array` and `close_tick_map` use `UncheckedAccount` for pool

**Files:**
- `programs/mnm-amm/src/instructions/close_bin_array.rs:18`
- `programs/mnm-amm/src/instructions/close_tick_map.rs:15`

**Description:** Pool is an `UncheckedAccount` with manual authority extraction by reading raw bytes at offset 8..40. This works but bypasses Anchor's discriminator check — a closed or non-pool account could be passed as long as it has ≥40 bytes of data with a matching pubkey at the right offset.

**Mitigating factors:** The `bin_array.pool` / `tick_map.pool` field must match the passed pool key, and the bin_array/tick_map are Anchor `AccountLoader` with discriminator validation. An attacker would need to find an account whose bytes 8..40 match their own pubkey AND is referenced by a valid bin_array. This is practically infeasible.

**Recommendation:** Consider using `AccountLoader<'info, PoolState>` instead of `UncheckedAccount` for stronger type safety, or document the manual validation rationale.

---

### LOW-02: `zero_copy(unsafe)` on all state accounts

**Files:**
- `programs/mnm-amm/src/state/bin_array.rs:41`
- `programs/mnm-amm/src/state/pool.rs:3`
- `programs/mnm-amm/src/state/position.rs:10`
- `programs/mnm-amm/src/state/tick_map.rs:13`

**Description:** All state structs use `#[account(zero_copy(unsafe))]`. The `unsafe` variant skips Anchor's alignment/size checks at runtime. All structs are `#[repr(C)]` with careful layout comments and use `bytemuck::Pod + Zeroable` where needed. The layouts appear correct based on manual verification.

**Impact:** Low — layouts are manually verified and correct. But any future field addition could silently break alignment without runtime checks.

**Recommendation:** Consider adding compile-time `static_assert` for struct sizes (e.g., `const _: () = assert!(std::mem::size_of::<PoolState>() == 376);`) to catch regressions.

---

### LOW-03: Manual account closing pattern (revival attack surface)

**Files:**
- `programs/mnm-amm/src/instructions/close_pool.rs:50-63`
- `programs/mnm-amm/src/instructions/close_position.rs:38-51`
- `programs/mnm-amm/src/instructions/close_bin_array.rs:42-54`

**Description:** Close instructions manually zero data, drain lamports, assign to system program, and realloc to 0. This is the correct pattern to prevent revival attacks (where someone sends lamports back to keep the account alive with stale data). The `realloc(0, false)` + `assign(&system_program::ID)` combination properly deactivates the account.

**Impact:** None — the implementation is correct. Noting for completeness.

**Recommendation:** No action needed. The pattern is sound.

---

### INFO-01: DEPLOY_AUTHORITY is a public key constant (intentional)

**File:** `programs/mnm-amm/src/lib.rs:17`

**Description:** `DEPLOY_AUTHORITY` is a Pubkey constant (`5NQ9HN6VeWTsrwa3EcXQAoX2ZjWgJ9RfRrjT15La5K36`). This is the deploy/upgrade authority's public key, not a secret. Used for migration gating in `migrate_bin_array` and close instructions.

**Impact:** None — this is correct design.

---

### INFO-02: Authorization model is sound

**Description:** All instructions have proper authorization:
- **Pool admin ops** (pause, unpause, claim_protocol_fees, configure_shift, reconcile, close_pool): `authority.key() == pool.authority`
- **LP ops** (add/remove liquidity, claim_fees, move_liquidity, close_position, set_shift_mode): `position.owner == owner` via `has_one`
- **Swap**: User signs as token source owner
- **Migrations**: Pool authority OR DEPLOY_AUTHORITY
- **Init ops**: Creator becomes authority

---

### INFO-03: Overflow protection is comprehensive

**Description:** All arithmetic in instructions uses either `checked_add`/`checked_sub` (returning `MathOverflow` error) or `saturating_add`/`saturating_sub` where safe. The Q64.64 math in `bin_math.rs` uses `saturating_add` for intermediate results. Fee math uses wrapping arithmetic intentionally (matching Uniswap V3 pattern). `compute_fee` uses ceiling division which is correct for fee collection.

---

### INFO-04: `remove_liquidity` correctly caps withdrawals to vault balance

**File:** `programs/mnm-amm/src/instructions/remove_liquidity.rs:158-162`

**Description:** Withdrawal amounts are capped to `vault_balance - protocol_fees` before CPI transfer, preventing vault drain from rounding errors.

---

### INFO-05: Frontend uses env vars correctly

**File:** `app/src/lib/constants.ts`

**Description:** `NEXT_PUBLIC_*` variables expose only:
- `NEXT_PUBLIC_RPC_URL` — public RPC endpoint (defaults to public Solana API)
- `NEXT_PUBLIC_PROGRAM_ID` — program address (public by nature)
- `NEXT_PUBLIC_DEMO_POOL_ADDRESS` — pool address (public)
- `NEXT_PUBLIC_SEED_POOLS` — pool addresses (public)
- `NEXT_PUBLIC_TOKEN_SYMBOLS` — token metadata (public)

No secrets are leaked through `NEXT_PUBLIC_*` vars. No XSS vectors found (no `dangerouslySetInnerHTML`, `eval`, or `innerHTML` usage).

---

### INFO-06: `.gitignore` coverage

**File:** `.gitignore`

**Description:** Covers:
- `mainnet/.env`, `.env`, `.env*.local`, `.env.production`
- `*.keypair`, `*-keypair.json`, `deploy-authority.json`, `program-keypair.json`
- `app/.env.local`, `app/.env.mainnet`

This is adequate. No secret files found committed.

---

## Checklist Summary

| Check | Status | Notes |
|-------|--------|-------|
| Signer checks on all instructions | ✅ PASS | All ops require appropriate signer |
| Integer overflow protection | ✅ PASS | checked_* or saturating_* throughout |
| Account validation (wrong account) | ✅ PASS | PDAs + has_one + manual checks |
| PDA derivation correctness | ✅ PASS | Seeds match across init/use |
| Reentrancy / CPI vulnerabilities | ✅ PASS | No reentrant CPI patterns |
| Close instruction revival attacks | ✅ PASS | Proper zero+drain+assign+realloc pattern |
| remove_liquidity vault cap | ✅ PASS | Capped to available_x/y |
| migrate_bin_array double-call | ✅ PASS | Checks `current_data_len == old_total` |
| reconcile_pool admin-gated | ⚠️ ADVISORY | Admin-gated but single-array limitation (MEDIUM-01) |
| Hardcoded secrets in source | ⚠️ HIGH | RPC API key hardcoded (HIGH-01) |
| Token account ownership | ✅ PASS | Anchor validates + explicit constraints |
| unsafe blocks | ✅ PASS | Only `zero_copy(unsafe)` — layouts verified |
| SDK secrets | ✅ PASS | No private keys or API keys in SDK |
| Frontend secrets | ✅ PASS | Only public values in NEXT_PUBLIC_* |
| XSS vectors | ✅ PASS | No dangerous patterns found |
| .gitignore coverage | ✅ PASS | Covers all secret file patterns |
| Config file credentials | ⚠️ HIGH | RPC key in mainnet scripts (HIGH-01) |
| Docs infrastructure exposure | ✅ PASS | No internal infra details |

---

## Recommendations Priority

1. **HIGH-01:** Rotate RPCPool API key and remove from source → move all to `.env`
2. **MEDIUM-01:** Fix or document `reconcile_pool` single-array limitation
3. **MEDIUM-02/03:** Add token program validation to `remove_liquidity` and `claim_fees`
4. **LOW-02:** Add compile-time size assertions for zero_copy structs
