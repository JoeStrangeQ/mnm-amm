# MnM AMM — Security Vulnerability Checklist

> Comprehensive security review for mainnet deployment.  
> Last updated: 2026-02-16

## Severity Legend
- 🔴 **Critical** — Funds at risk, immediate fix required
- 🟠 **High** — Significant exploit potential
- 🟡 **Medium** — Limited impact or requires conditions
- 🟢 **Low** — Minor issue, defense-in-depth

## Status Legend
- ✅ Fixed — Verified in code
- 🔲 Open — Needs fix
- ⚠️ Accepted — Known risk, documented mitigation

---

## 1. On-Chain Program Security

### 1.1 Arithmetic Safety

| # | Issue | Severity | Status | Mitigation |
|---|-------|----------|--------|------------|
| V-01 | **Integer overflow in swap math** — Multiplication of amount × fee_bps could overflow u64 | 🟠 High | ✅ Fixed | Intermediate math uses u128; `overflow-checks = true` in release profile |
| V-02 | **Q64.64 precision loss at boundary bins** — Extreme bin IDs (near i32 limits) may lose precision in price calc | 🟡 Medium | ⚠️ Accepted | Practical bin range is much smaller than i32; getPriceFromBinId saturates gracefully |
| V-03 | **Division by zero in q64_div** — Zero divisor produces u128::MAX | 🟢 Low | ✅ Fixed | Returns u128::MAX → downstream slippage check catches impossible price |
| V-04 | **Fee accumulator wrapping** — `fee_growth_global` uses wrapping_add/sub intentionally | 🟢 Low | ✅ Fixed | By design (like Uniswap V3); checkpoint math handles wraparound correctly |
| V-05 | **Checked arithmetic in swap loop** — All add/sub/mul in hot path must use checked ops | 🟠 High | ✅ Fixed | `overflow-checks = true` in Cargo.toml; Rust panics on overflow in release |

### 1.2 Access Control & PDA Validation

| # | Issue | Severity | Status | Mitigation |
|---|-------|----------|--------|------------|
| V-06 | **PDA seed verification** — Pool, BinArray, TickMap, Position, Vault PDAs all verified by Anchor constraints | 🔴 Critical | ✅ Fixed | Anchor `#[account]` constraints enforce canonical PDA derivation |
| V-07 | **M-01: Output token account ownership** — `remove_liquidity`, `claim_fees`, `swap` must verify token account owner == signer | 🔴 Critical | ✅ Fixed | Owner constraints added to all three instructions |
| V-08 | **Position owner check** — `add_liquidity`, `remove_liquidity`, `claim_fees` require position.owner == signer | 🔴 Critical | ✅ Fixed | Anchor constraint `has_one = owner` |
| V-09 | **Token vault ownership** — Vaults must be PDA-owned (only program can sign transfers) | 🔴 Critical | ✅ Fixed | Vaults derived as PDAs with pool as seed; Anchor verifies ownership |
| V-10 | **Admin-only instructions** — `pause`, `configure_shift`, `claim_protocol_fees` gated by admin signer | 🟠 High | ✅ Fixed | Signer constraint on authority field |
| V-11 | **close_position lamport drain** — Verify close_position returns rent to position owner, not arbitrary address | 🟡 Medium | 🔲 Open | Need to verify Anchor `close = owner` constraint; if missing, attacker could drain rent |

### 1.3 Reentrancy & Ordering

| # | Issue | Severity | Status | Mitigation |
|---|-------|----------|--------|------------|
| V-12 | **State updates before CPI** — All state mutations happen before token transfers | 🔴 Critical | ✅ Fixed | CEI pattern: Check → Effect → Interaction |
| V-13 | **No external CPI** — Only SPL Token program is called via CPI | 🟠 High | ✅ Fixed | No external program invocations besides token transfers |
| V-14 | **Swap state committed before fee distribution** — Fee growth updated atomically with swap | 🟠 High | ✅ Fixed | Single instruction, atomic state update |

### 1.4 Economic Attacks

| # | Issue | Severity | Status | Mitigation |
|---|-------|----------|--------|------------|
| V-15 | **Sandwich attacks** — MEV bots front-run swaps to extract value | 🟠 High | ⚠️ Accepted | Slippage protection via `min_amount_out`; bin shifting makes prediction harder; users should set tight slippage |
| V-16 | **Flash loan fee capture** — Add liquidity → swap → claim fees in one tx | 🟡 Medium | ✅ Fixed | Separate transactions required for add + swap + claim; Solana's model prevents atomic multi-user interactions |
| V-17 | **Price manipulation via dust deposits** — Attacker deposits dust to shift active bin | 🟡 Medium | ✅ Fixed | Active bin updates require actual liquidity consumption; dust deposits don't affect active bin ID |
| V-18 | **Fee extraction double-claim** — Claiming fees twice from same checkpoint | 🟠 High | ✅ Fixed | H-05 fix: per-bin fee checkpoints in Position; claim updates checkpoint atomically |
| V-19 | **IL amplification via bin shifting** — Shift mode could amplify impermanent loss if manipulated | 🟡 Medium | ⚠️ Accepted | Shift is opt-in per position; cooldown prevents rapid exploitation; user accepts IL risk |
| V-20 | **Cross-bin arbitrage** — Stale bin prices exploitable between bin crossings | 🟡 Medium | ⚠️ Accepted | Inherent to DLMM design; max bin crossings limit bounds the arbitrage window |
| V-21 | **Price manipulation via bin shifting mechanism** — Attacker triggers shifts to move liquidity to unfavorable bins | 🟠 High | ⚠️ Accepted | Shifts only occur during legitimate bin crossings in swaps; cooldown prevents rapid abuse |

### 1.5 Bin Boundary Edge Cases

| # | Issue | Severity | Status | Mitigation |
|---|-------|----------|--------|------------|
| V-22 | **BinArray boundary crossing** — Swap spanning two BinArrays requires correct array loading | 🟡 Medium | 🔲 Open | On-chain: handled by passing multiple bin_array accounts; Quote engine (amm-core) currently stops at array boundary — underquotes large trades |
| V-23 | **Empty bin traversal** — Swap through bins with zero liquidity | 🟢 Low | ✅ Fixed | H-03 active_bins bitmap enables O(1) skip of empty bins |
| V-24 | **Max bin crossings exceeded** — Swap needs more crossings than allowed | 🟢 Low | ✅ Fixed | Fails cleanly with `MaxCrossingsExceeded` error; user retries with smaller amount |
| V-25 | **Negative bin ID handling** — Euclidean division for negative bin IDs in BinArray index calc | 🟡 Medium | ✅ Fixed | `div_euclid` used on-chain and in SDK; tested with negative IDs |

---

## 2. Off-Chain / API Security

### 2.1 Aggregator API (`amm-api`)

| # | Issue | Severity | Status | Mitigation |
|---|-------|----------|--------|------------|
| V-26 | **API is read-only** — No admin/write endpoints exposed | 🟡 Medium | ✅ Fixed | Only /quote, /swap, /pools, /pool/:addr, /health endpoints |
| V-27 | **RPC URL leaked in responses** — Error messages could expose RPC endpoint | 🟡 Medium | 🔲 Open | Need to sanitize error responses; don't include internal URLs |
| V-28 | **Rate limiting** — No rate limiting on public API | 🟡 Medium | 🔲 Open | Add tower-http rate limiting before public deployment |
| V-29 | **CORS policy** — Currently `CorsLayer::permissive()` | 🟡 Medium | 🔲 Open | Restrict to known frontend origins in production |
| V-30 | **Placeholder pubkeys in /swap response** — user_token_in/out/user are `Pubkey::default()` | 🟢 Low | 🔲 Open | Documented via `callerFillIndices`; should use sentinel value or separate fields |

### 2.2 Frontend

| # | Issue | Severity | Status | Mitigation |
|---|-------|----------|--------|------------|
| V-31 | **No private keys in client bundle** — Wallet adapter handles signing | 🔴 Critical | ✅ Fixed | Standard Solana wallet adapter pattern |
| V-32 | **RPC URL exposure** — Frontend RPC URL visible in bundle | 🟢 Low | ⚠️ Accepted | RPC is rate-limited project key, not admin; standard practice |
| V-33 | **XSS via token metadata** — Malicious token names/symbols could inject scripts | 🟡 Medium | 🔲 Open | Need to sanitize all token metadata before rendering |
| V-34 | **CSP headers** — Content Security Policy not configured | 🟡 Medium | 🔲 Open | Add CSP headers in Vercel config |
| V-35 | **eval() usage** — No dynamic code execution | 🟠 High | ✅ Fixed | No eval/Function constructor in codebase |

---

## 3. Key Management

| # | Issue | Severity | Status | Mitigation |
|---|-------|----------|--------|------------|
| V-36 | **Deploy authority key security** — Single signer, stored on developer machine | 🔴 Critical | ⚠️ Accepted | Stored in 1Password + filesystem; plan to migrate to Squads multisig |
| V-37 | **Upgrade authority** — Program is upgradeable, authority can deploy new code | 🔴 Critical | ⚠️ Accepted | Intentional for early mainnet; will transfer to multisig when stable |
| V-38 | **Multisig migration timeline** — No hard deadline for multisig transfer | 🟠 High | 🔲 Open | Target: within 2 weeks of stable mainnet operation |
| V-39 | **RPC API key in .env files** — Triton key could be committed to git | 🟡 Medium | ✅ Fixed | .gitignore covers .env, .env.local, .env.mainnet |
| V-40 | **Keypair files in repo** — Wallet JSON files must never be committed | 🟠 High | ✅ Fixed | .gitignore covers *.json keypair patterns; 1Password for backup |

---

## 4. Aggregator-Specific

| # | Issue | Severity | Status | Mitigation |
|---|-------|----------|--------|------------|
| V-41 | **Quote accuracy** — Off-chain quote must match on-chain execution | 🟠 High | 🔲 Open | No integration test exists; compare-quotes.ts created but untested |
| V-42 | **Cross-BinArray quoting** — amm-core stops at BinArray boundary | 🟠 High | 🔲 Open | Underquotes large trades; need to fetch adjacent BinArrays |
| V-43 | **CPI swap discriminator** — Using `hash("global:swap")` — may not match Anchor | 🟠 High | 🔲 Open | Untested against live program; Anchor uses `hash("global:swap")[..8]` |
| V-44 | **Slippage bounds** — API default slippage of 50 bps may be too tight or too loose | 🟡 Medium | ⚠️ Accepted | Configurable per request; 50 bps is reasonable default |
| V-45 | **Transaction validity window** — Quote may be stale by time user signs | 🟡 Medium | ⚠️ Accepted | Standard issue; `min_amount_out` protects against staleness |

---

## 5. Dependency Risks

| # | Issue | Severity | Status | Mitigation |
|---|-------|----------|--------|------------|
| V-46 | **cargo audit: bincode unmaintained** — Transitive from solana-sdk | 🟢 Low | ⚠️ Accepted | Cannot fix; upstream Solana dependency |
| V-47 | **cargo audit: keccak yanked** — Transitive from solana-sdk | 🟢 Low | ⚠️ Accepted | Cannot fix; upstream Solana dependency |
| V-48 | **npm audit: 33 vulnerabilities** — Mostly from @solana/wallet-adapter transitive deps | 🟡 Medium | 🔲 Open | Run `npm audit fix`; document accepted risks for transitive vulns |

---

## Summary

| Severity | Total | Fixed | Open | Accepted |
|----------|-------|-------|------|----------|
| 🔴 Critical | 7 | 5 | 0 | 2 |
| 🟠 High | 12 | 5 | 5 | 2 |
| 🟡 Medium | 17 | 6 | 6 | 5 |
| 🟢 Low | 7 | 5 | 1 | 1 |
| **Total** | **43** | **21** | **12** | **10** |

### Priority Open Items
1. **V-42** Cross-BinArray quoting (aggregator accuracy)
2. **V-43** CPI swap discriminator verification
3. **V-41** Quote vs on-chain integration test
4. **V-38** Multisig migration timeline
5. **V-11** close_position lamport drain check
6. **V-27/V-28/V-29** API hardening (error sanitization, rate limiting, CORS)
7. **V-33/V-34** Frontend security (XSS, CSP)
