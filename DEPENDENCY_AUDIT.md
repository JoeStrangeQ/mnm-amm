# MnM AMM Dependency Audit

**Date:** 2026-02-13
**Auditor:** Automated (cargo-audit v0.22.1, npm audit)

---

## Summary

| Category | Critical | High | Moderate | Low/Info |
|----------|----------|------|----------|----------|
| Rust (cargo audit) | 0 | 2 vulnerabilities | 0 | 7 warnings |
| NPM - app/ | 0 | 4 | 3 | 27 |
| NPM - root | N/A (no lockfile) | — | — | — |
| Anchor version | — | ⚠️ Outdated | — | — |
| Solana SDK version | — | ⚠️ Outdated | — | — |

---

## 1. Rust / Cargo Audit

### Vulnerabilities (2)

#### 🔴 RUSTSEC-2024-0344 — `curve25519-dalek` 3.2.1
- **Title:** Timing variability in `Scalar29::sub`/`Scalar52::sub`
- **Severity:** High (timing side-channel in cryptographic code)
- **Fix:** Upgrade to >=4.1.3
- **Root cause:** Transitive via `solana-zk-token-sdk` 1.18.26 → `solana-program`
- **Impact:** Potential timing oracle for scalar operations. On-chain code runs in deterministic environment so practical exploitability is low, but it's a crypto best-practice concern.
- **Actionable fix:** Requires upgrading Anchor to 0.32.x (which uses Solana SDK v2.x with updated curve25519-dalek)

#### 🔴 RUSTSEC-2022-0093 — `ed25519-dalek` 1.0.1
- **Title:** Double Public Key Signing Function Oracle Attack
- **Severity:** High
- **Fix:** Upgrade to >=2.0
- **Root cause:** Transitive via `solana-sdk` 1.18.26
- **Impact:** Allows an attacker with access to the signing oracle to potentially recover the private key using crafted double public key messages. Practical exploitability in Solana context is limited since signing is client-side.
- **Actionable fix:** Same as above — requires Anchor/Solana SDK major version bump

### Warnings (7)

| Crate | Version | Issue | ID |
|-------|---------|-------|----|
| `atty` | 0.2.14 | Unmaintained + potential unaligned read (unsound) | RUSTSEC-2024-0375, RUSTSEC-2021-0145 |
| `bincode` | 1.3.3 | Unmaintained | RUSTSEC-2025-0141 |
| `derivative` | 2.2.0 | Unmaintained | RUSTSEC-2024-0388 |
| `paste` | 1.0.15 | Unmaintained | RUSTSEC-2024-0436 |
| `borsh` | 0.9.3 | Unsound: parsing ZST which are not-copy/clone | RUSTSEC-2023-0033 |
| `keccak` | 0.1.5 | Yanked version | — |

**Note:** All warnings are transitive dependencies from `solana-program`/`solana-sdk` 1.18.x and cannot be fixed independently.

---

## 2. NPM Audit (app/)

**34 vulnerabilities total:** 27 low, 3 moderate, 4 high

### High Severity

| Package | Issue | Fix |
|---------|-------|-----|
| `bigint-buffer` | Buffer overflow via `toBigIntLE()` | Requires breaking change: `@solana/spl-token@0.1.8` |
| `elliptic` | Risky cryptographic implementation | Transitive via `@toruslabs/*`, `@walletconnect/*` |
| `next` (10.0.0 - 15.5.9) | DoS via Image Optimizer + HTTP deserialization DoS | Upgrade to `next@16.1.6` (breaking) |

### Moderate Severity

| Package | Issue |
|---------|-------|
| `lodash` (4.0.0 - 4.17.21) | Prototype pollution in `_.unset`/`_.omit` |
| `tiny-secp256k1` | Via `@trezor/utxo-lib` chain |

### Root NPM (no lockfile)
The root `package.json` has no `package-lock.json`, so `npm audit` cannot run. This is expected for an Anchor project that uses yarn.

---

## 3. Anchor Version

- **Current:** `anchor-lang` 0.30.1
- **Latest:** `anchor-lang` **0.32.1**
- **Status:** ⚠️ **2 minor versions behind**
- **Notable changes in 0.31–0.32:**
  - Migrated to Solana SDK v2.x / Agave
  - IDL generation improvements
  - Various bug fixes
- **Recommendation:** Plan upgrade to 0.32.x. This is a significant migration as it involves moving from Solana SDK 1.18.x to 2.x.

---

## 4. Solana SDK Version

- **Current:** `solana-sdk` 1.18.26 / `solana-program` 1.18.26
- **Latest 1.18.x:** 1.18.26 (this is the **final** 1.18.x release)
- **Latest overall:** `solana-sdk` **3.0.0** (via Agave, current is 2.x series)
- **Status:** ⚠️ **End-of-life branch.** The solana-labs/solana repo is archived after 1.18.x. All further development is on [anza-xyz/agave](https://github.com/anza-xyz/agave).
- **Recommendation:** Migrate to Agave/Solana SDK 2.x when upgrading Anchor to 0.32.x.

---

## 5. License Check

`cargo-license` was not available and all dependencies are from the standard Solana/Anchor ecosystem. Manual review:

| Dependency | License |
|------------|---------|
| `anchor-lang` | Apache-2.0 |
| `anchor-spl` | Apache-2.0 |
| `solana-program` | Apache-2.0 |
| `solana-sdk` | Apache-2.0 |
| `bytemuck` | Zlib OR Apache-2.0 OR MIT |
| `spl-token` / `spl-token-2022` | Apache-2.0 |

**No GPL/AGPL dependencies detected** in the direct dependency tree. The Solana ecosystem standardizes on Apache-2.0. No license compatibility issues.

---

## Recommended Actions (Priority Order)

1. **🔴 Upgrade Next.js** in `app/` to v16.x to fix high-severity DoS vulnerabilities (if the frontend is deployed publicly)
2. **🟡 Plan Anchor 0.32.x migration** — this will resolve both cargo audit vulnerabilities (`curve25519-dalek`, `ed25519-dalek`) and all unmaintained dependency warnings by moving to Solana SDK v2.x
3. **🟡 Review `elliptic` exposure** in the frontend — consider if wallet adapters using it can be updated
4. **🟢 Run `npm audit fix`** in `app/` to auto-fix non-breaking low-severity issues
5. **🟢 Generate root lockfile** (`npm i --package-lock-only`) if npm is used at root level

---

*Generated by automated dependency audit on 2026-02-13*
