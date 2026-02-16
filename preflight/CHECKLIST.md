# MnM AMM — Mainnet Preflight Checklist

**Updated:** 2026-02-16
**Program:** MnM AMM (DLMM with Bin Shifting)
**Mainnet Program ID:** MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5
**Status:** 🟡 IN PROGRESS (Mainnet-only)

---

## ✅ DONE

### 1. Toolchain Alignment
- [x] Anchor CLI 0.31.1, Solana CLI 3.0.15, anchor-lang 0.31.1
- [x] `anchor build` passes (with correct PATH)
- [x] `cargo test -p mnm-amm` — 30/30 pass
- [x] `next build` (frontend) — clean
- **Note:** PATH must include `~/.local/share/solana/install/active_release/bin`

### 2. Security Finding M-01 — Output Token Ownership
- [x] `remove_liquidity.rs` — `user_token_x/y.owner == owner.key()` ✅
- [x] `claim_fees.rs` — `user_token_x/y.owner == owner.key()` ✅
- [x] `swap.rs` — `user_token_out.owner == user.key()` ✅
- All constraints verified in code.

### 3. Frontend Fixes (from this session)
- [x] Decimal input in AddLiquidityForm — `parseDecimalToBN()` helper
- [x] Decimal input in SwapPanel — same fix
- [x] `useTokenAccounts` hook exposes `decimalsX`/`decimalsY`
- [x] BinBar chart — single-asset bins render as solid color

### 4. Aggregator Integration Layer (commit 91e0b13)
- [x] `amm-core` — Pure quote engine, 12 tests ✅
- [x] `amm-cpi` — CPI instruction builders, 2 tests ✅
- [x] `amm-api` — REST quote service, compiles ✅

---

## 🔴 BLOCKERS (Must fix before deploy)

### 5. Aggregator Integration — Tighten Up
The crates compile but have real issues:
- [ ] **Wrong program ID bytes in amm-core** — were hardcoded wrong, patched but need verification against mainnet program
- [ ] **amm-core quote stops at array boundary** — doesn't handle cross-BinArray swaps. Will underquote larger trades.
- [ ] **CPI swap discriminator untested** — using `solana_program::hash::hash("global:swap")` but Anchor may use different namespace format
- [ ] **amm-api warnings** — unused variables, unused imports. Needs cleanup pass.
- [ ] **amm-api /swap returns placeholder pubkeys** — user_token_in/out/user are Pubkey::default(). API response should clearly mark these as "caller must fill" or use a different pattern.
- [ ] **No integration test** — nothing verifies the off-chain quote matches an on-chain swap

### 6. External Security Audit
- [ ] Get quotes from 2-3 firms (OtterSec, Neodyme, Sec3)
- [ ] Budget approval from Joe
- [ ] Schedule (after code freeze)
- **Skipping for now** per Joe's direction — focus on code readiness first

### 7. Program Deploy Authority
- [x] Generate mainnet deploy keypair (5NQ9HN6VeWTsrwa3EcXQAoX2ZjWgJ9RfRrjT15La5K36)
- [ ] Secure deploy authority key (hardware wallet recommended)
- [ ] Test upgrade authority transfer on localnet before mainnet
- **Decision (Feb 14):** Single signer first, Squads multisig later

### 8. Jupiter Submission
Even with the universal API, Jupiter still needs:
- [ ] Either a PR to their repo with Amm trait adapter, OR
- [ ] Contact Jupiter team to use our REST quote API
- [ ] This is post-deploy but critical for volume

---

## 🟡 IMPORTANT (Should fix before deploy)

### 9. Shift Cooldown Bypass (L-02)
- **Issue:** `move_liquidity` checks cooldown but does NOT update `pool.last_shift_slot` after moving
- **Impact:** Rapid manual repositioning bypasses cooldown. MEV-style rebalancing possible.
- **Fix:** Load pool mutably, set `pool.last_shift_slot = Clock::get()?.slot` after moves
- [ ] Fix move_liquidity.rs
- [ ] Add test for cooldown update

### 10. Dependency Audits
- **cargo audit:** 2 warnings (bincode unmaintained, keccak yanked) — both transitive from solana/spl deps, not fixable by us
- **npm audit:** 33 vulnerabilities (27 low, 3 moderate, 3 high) — mostly from @solana/wallet-adapter transitive deps (lodash prototype pollution)
- [ ] Run `npm audit fix` for non-breaking fixes
- [ ] Document accepted risks for transitive vulns

### 11. Frontend Mainnet Switch
- [ ] Mainnet RPC URL config (Helius/Triton/QuickNode)
- [ ] Update program ID to mainnet address
- [ ] Remove/hide test tokens (MNX, MNY) from UI
- [ ] Mainnet token registry integration (Jupiter token list)
- [ ] Concentrated presets UI — verify working
- [ ] Error handling for mainnet tx failures
- [ ] Rate limiting / CORS

### 12. Seed Liquidity
- [ ] Determine initial pool pairs (SOL-USDC most likely)
- [ ] Budget ($1K-$10K+)
- [ ] Fee tier + bin_step selection
- [ ] Initial active_bin_id calculation from oracle price

---

## 🟢 NICE TO HAVE (Post-launch)

### 13. TickMap Deprecation (I-01)
- TickMap partially redundant after H-03 BinArray.active_bins fix
- Consider removing in v2 to save rent

### 14. SDK dist/ in Git (I-02)
- [ ] Add sdk/dist to .gitignore
- [ ] npm publish workflow

### 15. Monitoring & Alerting
- [ ] Helius webhooks for tx monitoring
- [ ] TVL tracking dashboard
- [ ] Anomaly detection

### 16. Documentation
- [ ] Integration guide for protocols
- [ ] SDK API docs
- [ ] LP strategy guide

---

## Immediate TODO (Priority Order)

1. **Fix L-02:** `move_liquidity` cooldown bypass (quick, high-value)
2. **Tighten aggregator crates:**
   - Verify swap discriminator matches Anchor
   - Add cross-array quote support
   - Clean up warnings
   - Add integration test (off-chain quote vs on-chain swap)
3. **npm audit fix** on frontend
4. **Generate mainnet keypair** + test upgrade authority
5. **Contact auditors** for quotes

---

## Deploy Sequence (when blockers resolved)

1. Code freeze → tag release
2. `anchor build --verifiable`
3. Audit sign-off (or accept risk for soft launch)
4. `anchor deploy --provider.cluster mainnet`
5. Initialize first pool(s)
6. Seed liquidity
7. Submit to Jupiter
8. Open frontend to mainnet
9. Monitor 48hrs
10. Transfer upgrade authority to multisig

---

## Cost Summary

| Item | Estimate |
|------|----------|
| Program rent | ~3.73 SOL |
| Security audit | $15K-$50K |
| Seed liquidity | $1K-$10K+ |
| RPC (monthly) | $50-$200 |
| **Minimum total** | **~$16K-$20K** |
