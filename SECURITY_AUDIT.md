# MnM AMM — Independent Security Audit Report

**Auditor:** Claude (automated security review)
**Date:** 2026-02-13
**Scope:** Full repository — smart contract, SDK, frontend, scripts, secrets
**Repo:** `/Users/clawd/clawd/mnm-amm/`
**Previous Audit:** SENTINEL (2026-02-07, 28 findings), Kani formal verification (2026-02-13)

---

## Executive Summary

The MnM AMM has undergone significant remediation since the SENTINEL audit. All 4 critical and 7 high findings from SENTINEL appear to be **resolved** in the current codebase. The Kani formal verification confirms math module safety properties. However, this review identified **3 new medium-severity issues**, **4 low-severity issues**, and **2 informational findings** that should be addressed before mainnet deployment.

**Overall Risk Assessment: MEDIUM** — No fund-loss vulnerabilities found, but several issues could lead to griefing, minor value leakage, or operational problems.

### Finding Summary

| Severity | Count | Status |
|----------|-------|--------|
| Critical | 0 | — |
| High | 0 | — |
| Medium | 3 | NEW |
| Low | 4 | NEW |
| Info | 2 | NEW |

---

## SENTINEL Audit Remediation Verification

### ✅ C-01: Unvalidated Token Mints — FIXED
`initialize_pool.rs:21` — `token_mint_x` and `token_mint_y` are now `Box<Account<'info, Mint>>`, enforcing SPL Mint deserialization and Token program ownership.

### ✅ C-02: Unvalidated Mint Linkage in Vaults — FIXED
`initialize_vaults.rs:52-58` — Handler now validates `token_mint_x.key() == pool.token_mint_x` and `token_mint_y.key() == pool.token_mint_y`.

### ✅ C-03: Missing User Token Account Ownership — FIXED
- `add_liquidity.rs:56-57` — `user_token_x.owner == owner.key()` and `user_token_y.owner == owner.key()` constraints added.
- `swap.rs:40` — `user_token_in.owner == user.key()` constraint added.
- `remove_liquidity.rs` / `claim_fees.rs` — See M-01 below (partially fixed).

### ✅ C-04: Remove Liquidity Shares Validation — FIXED
`remove_liquidity.rs:82-85` — `require!(position.liquidity_shares[pos_index] >= share_amount)` now present with proper `checked_sub` on line 126.

### ✅ H-01/H-02: Position Index Corruption — FIXED
`add_liquidity.rs:85-87` and `move_liquidity.rs` — `lower_bin_id` is immutable after init. Position PDA seeds include `lower_bin_id`, making it structurally immutable.

### ✅ H-03: Bitmap Aliasing — FIXED
`bin_array.rs:51` — Added `active_bins: u64` field with 1:1 bit-to-bin mapping. Swap traversal (`swap.rs:147`) now uses `next_set_bit_u64(bin_array.active_bins, ...)` instead of the aliased `tick_map.bitmap`.

### ✅ H-04: Swap Bin ID Reconstruction — FIXED
`swap.rs:178` — After crossing, `current_bin_id = array_base + (next as i32)` reconstructs the actual bin ID from the inner index.

### ✅ H-05: Per-Bin Fee Tracking — FIXED
`position.rs:14-15` — `fee_checkpoint_x` and `fee_checkpoint_y` are now `[u128; 64]` arrays (per-bin). Fee settlement occurs before share modifications in `add_liquidity.rs:97-107`, `remove_liquidity.rs:89-99`, `move_liquidity.rs:78-102`, and `claim_fees.rs:59-82`.

### ✅ H-06: Fee Accounting After Claims — FIXED
`claim_fees.rs:85-86` — `position.fees_owed_x = 0; position.fees_owed_y = 0;` resets after claim.

### ✅ H-07: Protocol Fee Withdrawal — FIXED
`admin.rs:108-146` — `claim_protocol_fees_handler` added with authority-gated PDA-signed vault transfers.

### ✅ M-04: Pause Mechanism — FIXED
Pool pause checked in `add_liquidity.rs:73`, `swap.rs:63`, `remove_liquidity.rs:69`, `move_liquidity.rs:41`.

### ✅ M-05: Active Bin ID Range Validation — FIXED
`initialize_pool.rs:48-51` — `active_bin_id >= -100_000 && active_bin_id <= 100_000`.

### ✅ M-06: Same-Token Pool Prevention — FIXED
`initialize_pool.rs:44-47` — `token_mint_x.key() != token_mint_y.key()`.

### ✅ Fee BPS Validation (Kani finding) — FIXED
`initialize_pool.rs:39-42` — Individual caps at 999 + combined cap at 10,000. The Kani harness `verify_compute_fee_bounded` confirms `compute_fee` never exceeds input amount when `fee_bps <= 10000`.

### ✅ L-05: Close Position — FIXED
`close_position.rs` — Added `close_position` instruction with `close = owner` and guards for zero shares + zero unclaimed fees.

### ✅ I-02: Event Emission — FIXED
All instructions now emit events (`PoolCreated`, `LiquidityAdded`, `SwapExecuted`, etc.).

---

## New Findings

### M-01: Missing User Token Account Ownership on `remove_liquidity` and `claim_fees` Output Accounts

**Severity:** MEDIUM
**Files:**
- `programs/mnm-amm/src/instructions/remove_liquidity.rs:43-44`
- `programs/mnm-amm/src/instructions/claim_fees.rs:38-39`
- `programs/mnm-amm/src/instructions/swap.rs:43` (`user_token_out` only)

**Description:**
The `user_token_x` and `user_token_y` accounts in `remove_liquidity` and `claim_fees` have no `constraint` verifying `user_token_x.owner == owner.key()`. The position `has_one = owner` check ensures only the position owner can call, but tokens are sent to whatever accounts are passed.

Similarly, `swap.rs:43` (`user_token_out`) has no ownership check — only `user_token_in` is validated.

**Impact:** A position owner could accidentally (or intentionally via a malicious frontend) send their withdrawn tokens or fees to an arbitrary token account. Since the signer must own the position, this is self-griefing rather than theft of others' funds. However, a compromised frontend could redirect user withdrawals.

**Recommendation:** Add ownership constraints:
```rust
constraint = user_token_x.owner == owner.key() @ MnmError::Unauthorized,
constraint = user_token_y.owner == owner.key() @ MnmError::Unauthorized,
```

### M-02: `claim_protocol_fees` Missing Recipient Ownership Validation

**Severity:** MEDIUM
**File:** `programs/mnm-amm/src/instructions/admin.rs:60-63`

**Description:**
The `recipient_x` and `recipient_y` accounts in `ClaimProtocolFees` have no constraint verifying they belong to the authority. The authority is a signer, so only the pool admin can call this, but protocol fees could be sent to any token account.

**Impact:** Low in practice since authority is trusted, but violates defense-in-depth. A compromised authority key could be exploited to redirect protocol fees.

**Recommendation:** Add `constraint = recipient_x.owner == authority.key()` or document this as intentional (e.g., for multisig treasury setups).

### M-03: `.env.local` Files Present in Working Directory (Not Git-Tracked)

**Severity:** MEDIUM
**Files:**
- `.env.local` (root) — Contains Vercel OIDC JWT token
- `app/.env.local` — Contains Vercel OIDC JWT + `NEXT_PUBLIC_*` config

**Description:**
Both `.env.local` files contain Vercel OIDC tokens (JWTs). While `.gitignore` correctly excludes `*.env*.local`, these tokens are present in the working directory. The JWTs contain project/team identifiers and expire relatively quickly (~12h based on `iat`/`exp` claims), so the risk is time-limited.

The `NEXT_PUBLIC_*` variables in `app/.env.local` contain only public addresses and pool configs, which is appropriate.

**Impact:** If the working directory is shared or backed up, the OIDC tokens could be extracted. These tokens allow Vercel API access scoped to the project's development environment.

**Recommendation:**
1. Verify `.env.local` files are not accidentally committed (confirmed: `.gitignore` covers them).
2. Consider using `vercel env pull` just-in-time rather than persisting tokens.
3. Rotate/revoke any long-lived tokens if the directory has been shared.

### L-01: Swap `user_token_out` Can Be Any Token Account (Theft-Proof but Suboptimal)

**Severity:** LOW
**File:** `programs/mnm-amm/src/instructions/swap.rs:43`

**Description:**
`user_token_out` has no ownership constraint. The vault transfer is PDA-signed, so output tokens go to whatever account is passed. Since the user signs and pays the input, this is self-griefing. However, the account's mint is also not validated — if a user passes a token account with a different mint, the SPL Token transfer will fail at the CPI level, so there's no actual exploit.

**Impact:** Minimal — SPL Token program enforces mint matching. But explicit constraints improve error messages and prevent confusion.

**Recommendation:** Add `constraint = user_token_out.mint == pool.load()?.token_mint_y` (or X depending on direction). This requires conditional logic or separate account sets per direction.

### L-02: `move_liquidity` Doesn't Update `pool.last_shift_slot`

**Severity:** LOW
**File:** `programs/mnm-amm/src/instructions/move_liquidity.rs`

**Description:**
The `move_liquidity` instruction checks the shift cooldown (`pool.shift_cooldown_slots`) but reads `pool` immutably and never updates `pool.last_shift_slot`. The inline shift logic in `swap.rs:168` does update it. This means manual `move_liquidity` calls don't trigger cooldowns, potentially allowing rapid manual rebalancing that the cooldown was designed to prevent.

**Impact:** Cooldown bypass for manual liquidity moves. Depending on game theory, this could be used for MEV-style rebalancing.

**Recommendation:** Either:
1. Load `pool` mutably and update `last_shift_slot` after move operations.
2. Remove the cooldown check from `move_liquidity` if it's intentionally unrestricted.

### L-03: `scripts/bin-shifter.ts` and `scripts/devnet-swap.ts` Load Keypairs from Environment/Files

**Severity:** LOW
**Files:**
- `scripts/bin-shifter.ts:272-280`
- `scripts/devnet-swap.ts:50-51`

**Description:**
These scripts load wallet keypairs from `WALLET_KEYPAIR` env var (JSON array of secret key bytes) or filesystem paths. This is standard for devnet scripts but could be dangerous if used on mainnet without proper key management.

**Impact:** None for devnet. Risk of key exposure if scripts are adapted for mainnet without switching to hardware wallets or MPC.

**Recommendation:** Add prominent warnings in script headers: "DO NOT use with mainnet keypairs." Consider using wallet adapter or hardware wallet integration for production.

### L-04: `q64_mul` Silent Overflow at Extreme Bin IDs

**Severity:** LOW (acknowledged from SENTINEL L-02, still present)
**File:** `programs/mnm-amm/src/math/bin_math.rs:66-67`

**Description:**
`q64_mul` uses unchecked addition on line 66 (`lo_hi + hi_lo + (lo_lo >> 64)`) which can overflow for very large Q64.64 values. The `active_bin_id` range cap (-100,000 to 100,000) significantly reduces the risk, but extreme bin IDs near the cap with large `bin_step` values could still trigger overflow in `pow_q64`.

**Impact:** Incorrect price computation at extreme bins, leading to mispriced swaps. The `active_bin_id` cap mitigates this substantially.

**Recommendation:** Add a Kani harness specifically for `pow_q64` with `bin_step=500, bin_id=100000` to verify no overflow occurs at the extremes.

### I-01: TickMap Is Partially Redundant

**Severity:** INFO

**Description:**
After the H-03 fix, swap traversal uses `bin_array.active_bins` (u64) instead of `tick_map.bitmap`. The TickMap is still written to during `add_liquidity`, `remove_liquidity`, and `move_liquidity` but is only read in `swap` (where it's loaded but no longer used for bin-finding). The TickMap account could potentially be removed to save rent and simplify the protocol.

**Recommendation:** Consider deprecating TickMap in a future version, or document its role as a secondary index for off-chain use.

### I-02: SDK `dist/` Committed to Git

**Severity:** INFO
**File:** `sdk/dist/`

**Description:**
The SDK build output (`sdk/dist/`) appears to be in the repository. While not a security issue, it increases repo size and can cause merge conflicts.

**Recommendation:** Add `sdk/dist` to `.gitignore` and use a build step or npm publish workflow instead.

---

## Integration Verification

### ✅ SDK Types Match Program State
- `sdk/src/types.ts` — `PoolState`, `Position`, `BinArray`, `Bin`, `TickMap` interfaces match the Rust `repr(C)` structs including shift fields.
- All new fields (`shiftEnabled`, `shiftDefaultMode`, `maxShiftBins`, `shiftCooldownSlots`, `lastShiftSlot`, `shiftMode`, `shiftLiquidityX`, `shiftLiquidityY`) are present.

### ✅ IDL Matches Program Instructions
All 16 instructions in `lib.rs` are present in `sdk/src/idl.ts`:
1. `initialize_pool`, 2. `initialize_tick_map`, 3. `initialize_vaults`, 4. `initialize_bin_array`, 5. `initialize_position`, 6. `add_liquidity`, 7. `swap`, 8. `remove_liquidity`, 9. `claim_fees`, 10. `move_liquidity`, 11. `pause_pool`, 12. `unpause_pool`, 13. `claim_protocol_fees`, 14. `close_position`, 15. `set_shift_mode`, 16. `configure_shift`

### ✅ PDA Derivation Consistency
`sdk/src/pda.ts` seeds match program seeds:
- Pool: `["pool", mintX, mintY, binStep(u16 LE)]`
- TickMap: `["tick_map", pool]`
- Vaults: `["vault_x"|"vault_y", pool]`
- BinArray: `["bin_array", pool, index(i32 LE)]`
- Position: `["position", pool, owner, lowerBinId(i32 LE)]`

### ✅ Account Constraints in IDL
IDL accounts mark `writable` and `signer` flags correctly. System program, token program, and rent sysvar addresses are hardcoded.

---

## Frontend Security

### ✅ No Secrets in Client Code
All client-side values use `NEXT_PUBLIC_*` env vars containing only public addresses and pool configs. No API keys, private keys, or sensitive data found in `app/src/`.

### ✅ Wallet Connection
`WalletProvider.tsx` uses standard `@solana/wallet-adapter-react` with Phantom adapter. `autoConnect` is enabled (standard UX pattern).

### ✅ No XSS Vectors
No `dangerouslySetInnerHTML`, `innerHTML`, or `eval()` found in the frontend codebase.

### ✅ RPC Endpoint Configuration
`app/src/lib/constants.ts:4` — Defaults to public devnet (`https://api.devnet.solana.com`), overridable via `NEXT_PUBLIC_RPC_URL`. For mainnet, should use a rate-limited RPC with proper CORS configuration.

### ⚠️ `NEXT_PUBLIC_TOKEN_SYMBOLS` Parsed with `JSON.parse`
`app/src/lib/constants.ts:71` — `JSON.parse(process.env.NEXT_PUBLIC_TOKEN_SYMBOLS || '{}')` runs at build time (Next.js), not client-side. No injection risk since env vars are set at deploy time, but malformed JSON would crash the build.

---

## Dependency Audit

No `npm audit` or `cargo audit` was run (tools not available in this environment). **Recommendation:** Run before mainnet:
```bash
cd app && npm audit
cd sdk && npm audit
cargo install cargo-audit && cargo audit
```

---

## Overall Risk Assessment

**Pre-mainnet readiness: MEDIUM-HIGH**

The protocol has addressed all critical and high findings from the SENTINEL audit. The Kani formal verification provides strong guarantees for the math module. The remaining issues are:

1. **M-01 (user_token ownership)** — Should be fixed before mainnet. While not directly exploitable for theft, a compromised frontend could redirect user funds.
2. **M-02 (protocol fee recipient)** — Low risk if authority is properly secured.
3. **L-02 (shift cooldown bypass)** — Design decision, should be documented.
4. **L-04 (q64_mul overflow)** — Mitigated by bin_id range cap, but verify with Kani at extremes.

**Recommended before mainnet:**
1. Fix M-01 (add ownership constraints on output token accounts)
2. Run `npm audit` and `cargo audit`
3. Add Kani harness for extreme bin_id + bin_step combinations
4. Get a human auditor re-review of the shift mechanism (new since SENTINEL)
5. Formal verification or testing of the inline bin shifting logic in `swap.rs:143-177`
