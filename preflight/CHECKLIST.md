# MnM AMM — Mainnet Preflight Checklist

**Created:** 2026-02-16
**Program:** MnM AMM (DLMM with Bin Shifting)
**Devnet Program ID:** AZT6LbAaaGMZsr7WXVGey5NuNskZzqjuzp66S5fFfdMo
**Status:** 🔴 NOT READY — See blockers below

---

## 🔴 BLOCKERS (Must fix before deploy)

### 1. Toolchain Mismatch
- **Issue:** Anchor CLI is 0.30.1 but program uses anchor-lang 0.31.1
- **Impact:** Cannot build locally (`cargo build-sbf` not found with current solana-cli 1.18.20)
- **Fix:** Either upgrade Anchor CLI to 0.31.1 OR downgrade program deps to 0.30.1
- **Also:** Need solana-cli 2.x for `cargo build-sbf` or use `cargo build-bpf` with 1.18.x
- [ ] Resolve toolchain versions
- [ ] Verify clean build from scratch
- [ ] Verify `anchor test` passes all 48 tests

### 2. Security Findings (M-01) — Output Token Ownership
- **Issue:** `remove_liquidity`, `claim_fees`, and `swap` output accounts lack ownership constraints
- **Impact:** Compromised frontend could redirect user withdrawals to attacker accounts
- **Fix:** Add `constraint = user_token_x.owner == owner.key()` on all output accounts
- [ ] Fix remove_liquidity.rs (lines 43-44)
- [ ] Fix claim_fees.rs (lines 38-39)
- [ ] Fix swap.rs (line 43 — user_token_out)
- [ ] Re-run tests

### 3. External Security Audit
- **Issue:** Only automated audits (SENTINEL + Claude review). No human auditor.
- **Impact:** Mandatory for credibility; automated tools miss logic bugs
- **Cost estimate:** $15K-$50K, 2-6 week lead time
- **Options:**
  - OtterSec, Neodyme, Halborn, Trail of Bits, Sec3 (Solana-native)
  - Consider Immunefi bug bounty as complement
- [ ] Get quotes from 2-3 firms
- [ ] Budget approval
- [ ] Schedule audit (after all code fixes are finalized)

### 4. Program Deploy Authority
- **Decision (Feb 14):** Single signer first, migrate to Squads multisig later
- [ ] Generate fresh mainnet deploy keypair (NOT the devnet one)
- [ ] Secure the deploy authority key (hardware wallet or multisig)
- [ ] Test upgrade authority transfer on devnet first

### 5. Jupiter AMM Interface
- **Issue:** #1 priority for volume. Without Jupiter integration, no swap routing.
- **Spec:** https://github.com/jup-ag/rust-amm-implementation
- [ ] Implement Jupiter AMM trait for MnM pools
- [ ] Test with Jupiter simulator
- [ ] Submit to Jupiter for review/listing

---

## 🟡 IMPORTANT (Should fix before deploy)

### 6. Shift Cooldown Bypass (L-02)
- **Issue:** `move_liquidity` doesn't update `pool.last_shift_slot`
- **Impact:** Manual moves bypass cooldown; MEV-style rapid rebalancing possible
- [ ] Decide: fix or document as intentional
- [ ] If fixing: load pool mutably in move_liquidity, update last_shift_slot

### 7. Extreme Bin Math Verification (L-04)
- **Issue:** `q64_mul` could overflow at extreme bin_id + bin_step combos
- [ ] Add Kani harness for `pow_q64(bin_step=500, bin_id=100000)`
- [ ] Verify no overflow at parameter extremes

### 8. Dependency Audits
- [ ] Run `cargo audit` on program deps
- [ ] Run `npm audit` in app/ and sdk/
- [ ] Update any critical CVEs

### 9. Frontend Mainnet Switch
- [ ] Add mainnet RPC URL config (paid RPC: Helius, Triton, or QuickNode)
- [ ] Update program ID to mainnet address
- [ ] Remove/hide devnet test tokens (MNX, MNY)
- [ ] Add mainnet token registry integration
- [ ] Concentrated presets UI (Sniper/Standard/Wide) — verify working
- [ ] Error handling for mainnet tx failures
- [ ] Rate limiting / CORS on RPC

### 10. Seed Liquidity
- [ ] Determine initial pool pairs (SOL-USDC? Other?)
- [ ] Budget for seed liquidity ($1K-$10K+)
- [ ] Plan fee tier selection
- [ ] Active bin ID / initial price calculation

---

## 🟢 NICE TO HAVE (Post-launch or parallel)

### 11. TickMap Deprecation (I-01)
- TickMap is partially redundant after H-03 fix
- Consider removing in v2 to save rent

### 12. SDK dist/ in Git (I-02)
- [ ] Add sdk/dist to .gitignore
- [ ] Set up npm publish workflow

### 13. Monitoring & Alerting
- [ ] Transaction monitoring (Helius webhooks or similar)
- [ ] Pool health dashboards
- [ ] TVL tracking
- [ ] Anomaly detection

### 14. Documentation
- [ ] Integration guide for other protocols
- [ ] API docs for SDK
- [ ] User-facing docs for LP strategies

---

## Deploy Sequence (when all blockers resolved)

1. Final code freeze → tag release
2. Build verifiable binary (`anchor build --verifiable`)
3. External audit sign-off
4. Deploy program to mainnet (`anchor deploy --provider.cluster mainnet`)
5. Initialize first pool(s)
6. Seed initial liquidity
7. Submit to Jupiter for aggregator integration
8. Open frontend to mainnet
9. Monitor first 48hrs closely
10. Transfer upgrade authority to multisig (post-stabilization)

---

## Cost Summary

| Item | Estimate |
|------|----------|
| Program rent | ~3.73 SOL (~$328) |
| Security audit | $15K-$50K |
| Seed liquidity | $1K-$10K+ |
| RPC (monthly) | $50-$200 |
| **Minimum total** | **~$16K-$20K** |
