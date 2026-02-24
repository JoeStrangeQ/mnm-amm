# Option 3: Yield Basis on Solana — Architecture Research

**Author:** Research Agent (Architect)
**Date:** 2026-02-23
**Status:** Research / Analysis
**Paper:** "Eliminating impermanent loss by leveraged liquidity" — Michael Egorov (12 June 2025)

---

## 1. Paper Summary (ELI5)

### How 2x Leverage Eliminates Impermanent Loss

**The problem:** When you provide liquidity to an AMM (say SOL/USDC), your position's value tracks √p where p is the price of SOL. If SOL doubles, you don't double — you only get √2 ≈ 1.41x. The difference between holding SOL (2x) and LP value (1.41x) is impermanent loss.

**The trick:** If you leverage your LP position at exactly 2x (borrow stablecoins equal to your LP value), your leveraged position's value becomes proportional to (√p)² = p. That's just... the price of SOL. No more IL. You track the underlying asset 1:1 while still earning trading fees.

**Why it works mathematically:** Egorov proves that a position with compounding leverage L has value V* ∝ (Vc)^L. For LP tokens where Vc ∝ √p, setting L=2 gives V* ∝ (√p)² = p. The key insight is that continuously maintaining the leverage ratio (not just setting it once) produces this exponential relationship.

**A convenient property:** At 2x leverage, the debt equals half the LP value. The stablecoin portion of the LP is also half. So the position always has roughly enough stablecoins to repay its debt — it's naturally self-collateralizing.

### The Releverage AMM

The hard part isn't the math — it's keeping leverage at exactly 2x as prices move. Manual rebalancing (like a keeper bot) requires waiting for 10%+ price moves before acting, creating large fluctuations and losses.

Instead, Egorov designs a **special-purpose AMM** that automatically rebalances leverage through arbitrage. This AMM uses a modified xy=k invariant (Eq. 14 in the paper):

```
(x₀(pₒ) - d) · y = I(pₒ)
```

Where:
- `y` = collateral (LP tokens)
- `d` = debt (borrowed stablecoins)
- `x₀` = a function of oracle price, derived from the target leverage ratio
- `I` = invariant (constant at given oracle price)

Arbitrageurs trade against this AMM whenever the leverage drifts from 2x, naturally restoring it. The AMM's fee is the cost of releverage — simulations show optimal fee around 0.7%.

### The Virtual Pool

Users don't interact with the releverage AMM directly. Instead, a **virtual pool** composites three operations atomically:

**Selling crypto → stablecoin:**
1. Flash-borrow stablecoins
2. Add balanced liquidity to base AMM (no price impact)
3. Sell resulting LP tokens in releverage AMM for stablecoins
4. Repay flash loan, return remainder to user

**Buying crypto ← stablecoin:**
1. Flash-borrow additional stablecoins
2. Buy LP tokens from releverage AMM
3. Remove balanced liquidity from base AMM
4. Use stablecoin portion to repay flash loan, return crypto to user

The exact flash loan amount for the buy direction is solved via a quadratic equation (Eq. 39-41).

### Key Assumptions & When It Breaks

1. **Requires a concentrated-liquidity AMM** — xy=k alone barely breaks even. Curve Cryptoswap (or similar concentrated liquidity) is needed to generate enough fees to overcome borrow costs + releverage losses.
2. **Oracle dependency** — The releverage AMM relies on accurate oracle prices. Stale/manipulated oracles break the system.
3. **Volatility limits** — If concentration parameter A is too high relative to volatility, the rebalancing algorithm fails catastrophically (Fig. 6d in paper). There's a cliff, not a gentle degradation.
4. **Arbitrage-only volume assumption** — All simulations assume volume comes purely from arbitrage. Real organic volume would improve returns; but the simulations are conservative.
5. **Borrow rate must be manageable** — APR ≈ 2×pool_rate - (borrow_rate + releverage_loss). If borrow rates spike, returns go negative.

---

## 2. Solana Architecture Design

### a) The Base AMM (MnM DLMM)

**Interaction model:** Yield Basis sits **on top of** the MnM DLMM. The DLMM itself doesn't need modifications — it just needs to:

1. Accept deposits of paired tokens and return LP position tokens
2. Allow balanced liquidity adds/removes (no price impact)
3. Support the standard swap interface

**Key consideration:** The paper uses Curve Cryptoswap, which has smooth concentrated liquidity that automatically recenters. MnM's DLMM uses discrete bins (like Meteora/Trader Joe). This is a **significant difference**:

- **Curve Cryptoswap:** Single invariant curve with continuous concentration that shifts toward current price via an internal mechanism. LP value tracks √p smoothly.
- **DLMM bins:** Discrete price ranges. LP value within a bin is linear, not √p. The √p behavior only emerges across the full position.

**Required analysis:** Does MnM DLMM's LP token value follow √p closely enough for the 2x leverage trick to work? If LPs are concentrated in very few bins, the relationship may deviate. This needs simulation with actual MnM parameters. If the DLMM uses a wide enough bin distribution that approximates Cryptoswap behavior, it should work. If positions are single-bin, it won't.

**Recommendation:** MnM DLMM likely needs a **managed position strategy** — a predefined bin distribution that mimics Cryptoswap's concentration profile. The Yield Basis system would only leverage positions following this strategy, not arbitrary user positions.

### b) The Lending/Borrowing Layer

**This is NOT a general lending protocol.** The paper describes a tightly coupled system where borrowing is internal to the Yield Basis mechanism. The releverage AMM itself manages the debt.

**Options:**

| Approach | Pros | Cons |
|----------|------|------|
| **Custom CDP (built-in)** | Full control, optimized for YB, no external dependency | More code to audit, need own liquidation |
| **Integrate Kamino/Marginfi** | Battle-tested, existing liquidity | LP token collateral pricing is hard, may not support MnM LP tokens, can't customize for YB needs |
| **Hybrid: Own CDP using Kamino vaults** | Borrow from existing pools, own collateral logic | Integration complexity |

**Recommendation: Custom CDP, built into the Yield Basis program.**

Rationale:
- The debt management is intimately tied to the releverage AMM — they share state (d, y, x₀)
- External lending protocols won't accept MnM LP tokens as collateral without significant integration work
- The paper's design assumes the borrowing is internal (the releverage AMM *is* the lending mechanism)
- Stablecoin borrowing comes from depositors providing stablecoins or from the protocol's own reserves

**Collateral pricing on-chain:** Use the formula from Eq. 21: `V = x₀ / (2L-1)`, where x₀ is computed from the quadratic (Eq. 20). This is oracle-based, not market-based, making it sandwich-resistant.

**Liquidation:** In this design, liquidation is largely unnecessary because the releverage AMM automatically rebalances. However, if oracle price moves faster than arbitrageurs can act, you need a fallback. On Solana:
- Keeper bots (Jito bundles for atomic liquidation) — 400ms block time is fast enough
- Cranks: Less reliable, but cheaper
- **Self-liquidating design:** At L=2, the position always has roughly enough stablecoins to close. Worst case is a partial loss, not insolvency.

### c) The Releverage AMM

This is the core innovation and the hardest part to implement on Solana.

**State per pool:**
```rust
pub struct ReleverageAmm {
    pub base_amm: Pubkey,          // MnM DLMM pool
    pub oracle: Pubkey,             // Pyth price feed
    pub collateral_y: u64,          // LP tokens held
    pub debt_d: u64,                // Stablecoins borrowed
    pub fee: u64,                   // AMM fee (basis points, ~70 = 0.7%)
    pub leverage_target: u8,        // 2 (fixed for now)
    pub stablecoin_mint: Pubkey,    // USDC mint
    pub lp_token_mint: Pubkey,      // MnM LP token mint
    pub total_shares: u64,          // ybSOL/ybBTC share supply
    pub share_mint: Pubkey,         // SPL mint for yield-basis shares
    pub admin_fee_collected: u64,   // Running admin fees
    pub staked_shares: u64,         // Shares staked for governance
    // ... bump, authority, etc.
}
```

**x₀ computation (Eq. 20):**
```
x₀ = (p_o·y + sqrt(p_o²·y² - 4·p_o·y·d·(L/(2L-1))²)) / (2·(L/(2L-1))²)
```

For L=2: `(L/(2L-1))² = (2/3)² = 4/9`

```
x₀ = (p_o·y + sqrt(p_o²·y² - (16/9)·p_o·y·d)) / (8/9)
```

This requires:
- 128-bit multiplication (u64 × u64 → u128) ✅ native in Rust/Solana
- Integer square root of u128 ✅ ~200 CU with Newton's method
- Fixed-point arithmetic (e.g., 18 decimal places) ✅ standard pattern

**Oracle integration:** Pyth on Solana provides sub-second price feeds. The releverage AMM reads `p_o` from Pyth at the start of every swap. Switchboard is an alternative. Both are well-supported.

**Swap execution:**
1. Read oracle price `p_o`
2. Compute `x₀` from current state (d, y) using Eq. 20
3. Compute invariant `I = (x₀ - d) · y`
4. Apply xy=k swap math with fee
5. Update d and y
6. Emit event for indexers

### d) The Virtual Pool

This is where Solana's architecture creates the most friction.

**The EVM approach:** Flash loans are native — borrow in one call, return in the same tx. The virtual pool contract orchestrates everything.

**The Solana approach:** No native flash loans. But we can achieve the same thing differently:

**Option 1: Multi-instruction transaction (RECOMMENDED)**

A single Solana transaction with multiple instructions:
1. **Instruction 1:** Borrow stablecoins from protocol reserve (program-owned token account)
2. **Instruction 2:** CPI to MnM DLMM — add balanced liquidity, receive LP tokens
3. **Instruction 3:** Swap LP tokens → stablecoins in releverage AMM
4. **Instruction 4:** Repay borrowed stablecoins
5. **Instruction 5:** Transfer remainder to user

All instructions are atomic — if any fails, everything reverts. This is Solana's equivalent of a flash loan.

**Alternatively:** A single instruction that does CPI calls:
1. Virtual pool program calls MnM DLMM (CPI depth 1)
2. Virtual pool program interacts with releverage AMM (CPI depth 1, same level)

CPI depth limit is 4, and we only need 1-2 levels. **This is feasible.**

**Flash loan alternative:** Use a "borrow-and-repay-in-same-tx" pattern. The virtual pool program lends from its own reserves, and a check at the end of the transaction ensures repayment. This is the standard Solana flash loan pattern (used by Marinade, Jupiter, etc.).

**Account count estimate for a virtual pool swap:**

| Account | Count |
|---------|-------|
| Virtual pool program | 1 |
| Releverage AMM state | 1 |
| Base AMM (MnM DLMM) pool state | 1 |
| Base AMM bin arrays (active bins) | 2-4 |
| Base AMM token vaults (2) | 2 |
| Oracle (Pyth) | 1 |
| User token accounts (in/out) | 2 |
| Protocol stablecoin reserve | 1 |
| LP token mint + accounts | 2 |
| Token program | 1 |
| MnM DLMM program | 1 |
| System accounts (clock, etc.) | 1 |
| **Total** | **~16-18** |

Solana limit is 64 accounts per transaction (with ALTs). **Easily within limits.**

### e) Deposits and Withdrawals

**Deposit flow (user deposits SOL to get ybSOL):**

Single transaction with multiple instructions:
1. User sends SOL (or wrapped SOL)
2. Program borrows Δd USDC from protocol reserve
3. CPI: Add (Δd USDC, SOL) as balanced liquidity to MnM DLMM → receive LP tokens
4. Update releverage AMM state: y += LP tokens, d += Δd
5. Compute value before/after using Eq. 21, mint proportional ybSOL shares to user

**Withdrawal flow (user burns ybSOL, receives SOL):**

1. User specifies ybSOL amount to burn (fraction t/s of total)
2. Reduce collateral by δc = y·t/s, reduce debt by δd = d·t/s
3. CPI: Remove δc LP tokens from MnM DLMM, receiving SOL + USDC
4. Use USDC portion to repay δd of debt
5. Send remaining SOL to user
6. Burn ybSOL shares

**Share token:** Standard SPL Token mint, controlled by the Yield Basis program PDA. `ybSOL`, `ybJitoSOL`, etc.

**Atomicity:** All steps fit in a single transaction. No need for Jito bundles — standard Solana tx atomicity suffices. Compute budget may need to be raised to 400K-600K CU but this is routine.

---

## 3. Solana-Specific Challenges

### Compute Limits

**Can the math fit in 200K CU?**

The critical computation is x₀ (Eq. 20):
- 2 multiplications (128-bit): ~10 CU each
- 1 square root (Newton's method, ~10 iterations): ~200 CU
- Division, addition: ~50 CU
- **Total for x₀: ~300 CU**

The quadratic for flash loan amount (Eq. 39-41): similar complexity, ~300 CU.

A full virtual pool swap needs: x₀ computation + invariant check + base AMM CPI + transfer logic.

**Estimate: 50K-150K CU for the Yield Basis math alone.** Add CPI to MnM DLMM (~100K-200K CU) and you're at 150K-350K CU total. With a 400K CU budget request (standard), **this fits comfortably.**

**Verdict: ✅ Feasible.** Solana's compute is not a blocker.

### Account Limits

As analyzed above, ~16-18 accounts for a virtual pool swap. With Address Lookup Tables (ALTs), this is trivial. Even without ALTs, it's under the 64-account limit.

**Verdict: ✅ No issue.**

### Composability (Jupiter Routing)

For Jupiter to route through the virtual pool:
- Implement the standard swap interface (Jupiter requires a specific instruction format)
- The virtual pool appears as a single AMM to Jupiter — it routes SOL↔USDC through it
- Jupiter already supports complex AMMs (Meteora DLMM, Orca Whirlpool)

**Verdict: ✅ Feasible, but requires Jupiter integration work (SDK adapter).**

### Oracle Dependency

The releverage AMM REQUIRES an oracle price to compute x₀. If the oracle is stale:

- **Pyth on Solana:** Updates every ~400ms (every slot). Staleness > 30s is rare.
- **Fallback:** If oracle is stale beyond threshold, reject swaps. The system pauses but doesn't lose funds.
- **Risk:** During extreme network congestion, oracle updates may be delayed. The releverage AMM becomes temporarily unusable, but positions aren't liquidated — they just drift from target leverage.

**Mitigation:** Use confidence intervals from Pyth. If confidence is too wide (volatile/uncertain price), increase fees or pause.

**Verdict: ⚠️ Manageable risk.** Oracle quality on Solana is generally excellent (Pyth is co-located with validators).

### Liquidation Speed

**This is largely a non-issue** because:
1. The releverage AMM rebalances via arbitrage, not liquidation
2. At L=2, positions are self-collateralizing
3. Solana's 400ms block time means arbitrageurs can rebalance within seconds
4. Even in a flash crash, the worst case is the position loses some value (like the paper's Fig. 6d), not insolvency

**Verdict: ✅ 400ms is more than fast enough.**

---

## 4. Economic Analysis

### Parameter Estimation for Solana Pairs

**SOL/USDC:**
- SOL is more volatile than BTC (annualized vol ~80-120% vs BTC's ~50-70%)
- Higher volatility = more arbitrage volume = higher pool fees
- But also = higher releverage losses
- Net effect: likely similar or slightly better APR than BTC/USD

**JitoSOL/SOL:**
- Very low volatility (JitoSOL tracks SOL + staking yield)
- Low fees from trading, but also very low releverage losses
- This pair probably doesn't benefit much from Yield Basis (IL is already minimal)

**mSOL/SOL, bSOL/SOL:** Same as JitoSOL/SOL — low IL to begin with.

### APR Estimation

Using the paper's formula: `APR = 2 × pool_rate - (borrow_rate + releverage_loss)`

**BTC/USD baseline from paper:**
- Pool rate: ~15% (concentrated AMM)
- Borrow rate: ~10%
- Releverage loss: ~6-8%
- Net APR: ~20% (2×15% - 10% - ~0% net... the paper's numbers imply releverage loss is low with optimal AMM fee)

Actually, re-reading the paper more carefully: the 20% APR is the *total* result after all costs. The pool rate with Cryptoswap concentration is high enough to absorb borrow + releverage costs.

**For SOL/USDC on Solana:**
- Pool fees: SOL/USDC pools on Meteora/Orca earn 10-40% APR depending on concentration and volume
- Borrow rate for USDC: 5-15% on Kamino/Marginfi (higher in bull markets)
- Releverage loss: ~6-8% (similar to BTC, scales with volatility)

**Optimistic scenario:** `APR = 2×20% - 10% - 7% = 23%`
**Moderate scenario:** `APR = 2×12% - 12% - 7% = 5%`
**Pessimistic scenario:** `APR = 2×8% - 15% - 8% = -7%` (negative in bear market with high borrow rates)

**Key insight:** Yield Basis is most attractive when pool fees are high (bull market, high volume) and borrow rates are moderate. In a bear market with low volume and high borrow rates, it can go negative.

### Internal vs External Borrowing

The paper assumes the protocol controls borrow rates (Curve controls crvUSD rates). For MnM:
- **Option A:** Internal stablecoin lending pool (depositors provide USDC, earn borrow rate). MnM controls the rate.
- **Option B:** Borrow from Kamino/Marginfi. Rate is market-driven, unpredictable.

**Recommendation: Option A (internal lending).** This is critical for economic viability — the protocol needs to control borrow rates to ensure APR stays positive. The paper explicitly uses borrow rate as an optimization parameter.

---

## 5. Implementation Roadmap

### Phase 1: Foundation (8-12 weeks)

**Build:**
1. **Releverage AMM program** — Core Solana program implementing Eq. 14-20
   - State management (d, y, x₀ computation)
   - Swap instruction (arbitrageurs rebalance leverage)
   - Oracle integration (Pyth)
   - ~3,000-5,000 LOC (Rust/Anchor)

2. **Internal stablecoin lending pool** — Simple deposit/borrow for USDC
   - Depositors provide USDC, earn interest
   - Only the Yield Basis program can borrow
   - ~1,500-2,500 LOC

3. **Share token accounting** — ybSOL mint/burn with value calculation
   - Deposit/withdrawal instructions
   - ~1,000-2,000 LOC

**Integrate:**
- MnM DLMM (existing) — CPI for add/remove liquidity
- Pyth oracle — price feeds

**Validate:**
- Simulation framework (port paper's Python simulations to validate on-chain math)
- Compare results against paper's BTC/USD benchmarks

### Phase 2: Virtual Pool & Composability (6-8 weeks)

**Build:**
1. **Virtual pool program** — Flash-loan-style atomic swaps
   - Crypto→stablecoin and stablecoin→crypto paths
   - Quadratic solver for flash amounts (Eq. 39-41)
   - ~2,000-3,000 LOC

2. **Jupiter integration** — SDK adapter for routing
   - Quote computation off-chain
   - Standard swap instruction interface

3. **Staking/unstaking & fee split** — Governance token mechanics (Eq. 24-38)
   - Optional for MVP; can defer

**Test:**
- Devnet deployment with test pairs
- Stress testing with simulated volatility
- Audit preparation

### Phase 3: Production (4-6 weeks)

- **Security audit** (mandatory — novel DeFi primitive, ~$150K-300K for top-tier firm)
- Mainnet deployment with conservative parameters (low A, wide fees)
- Gradual parameter optimization based on real data
- UI for deposits/withdrawals
- Monitoring & alerting infrastructure

### Summary

| Metric | Estimate |
|--------|----------|
| Total LOC (Rust) | 8,000-15,000 |
| Solana programs | 2-3 (Releverage AMM + Virtual Pool, possibly merged; Lending Pool) |
| Timeline | 5-7 months |
| Audit cost | $150K-300K |
| External dependencies | MnM DLMM, Pyth, SPL Token |

---

## 6. Risks and Limitations

### Flash Crash Scenario (SOL drops 50% in minutes)

**What happens:**
1. Oracle price updates rapidly
2. x₀ recomputes each swap — the releverage AMM adjusts its bonding curve
3. Arbitrageurs trade to rebalance leverage
4. If price moves faster than arbitrage can follow (e.g., extreme single-block move), leverage temporarily deviates from 2x

**Worst case:** Similar to paper's Fig. 6d — partial loss at the moment of breakdown, but the system recovers. At L=2, the position can't go to zero because the debt is always ≤ LP value. A 50% SOL crash means the LP position drops ~30% (√0.5 ≈ 0.71, then leveraged: 0.71² = 0.50, so it tracks SOL — which is the whole point). The user loses 50% in USD terms but that's identical to holding SOL. **No additional loss from IL.**

**Real risk:** If the concentration parameter A is too aggressive for SOL's volatility (higher than BTC's), the rebalancing algorithm could fail. SOL's higher vol means A must be lower → lower fees → potentially lower APR.

### Smart Contract Risk Surface

- **Releverage AMM:** Novel, unaudited primitive. The math is elegant but any implementation bug in x₀ computation, invariant checking, or fee application could drain funds.
- **Virtual pool atomicity:** If the flash-loan-repay check has any edge case, funds leak.
- **Oracle trust:** Single point of failure. Pyth manipulation (though difficult) could cause the releverage AMM to misprice.
- **Composability risk:** CPI between 2-3 programs must be thoroughly tested.

**Mitigation:** Multiple audits, formal verification of core math, bug bounty, conservative initial parameters.

### Oracle Manipulation

An attacker who can manipulate Pyth price for even one slot could:
1. Push x₀ to an extreme value
2. Swap at a favorable rate in the releverage AMM
3. Let oracle correct

**Mitigation:**
- Use Pyth's TWAP or confidence-weighted price, not spot
- Require oracle confidence interval < threshold
- Rate-limit large swaps
- Use multiple oracle sources (Pyth + Switchboard, take median)

### MEV Susceptibility

The releverage AMM IS an arbitrage target by design — that's how it works. But:
- **Sandwich attacks on virtual pool swaps:** Yes, possible. Standard slippage protection needed.
- **JIT (just-in-time) arbitrage:** Validators could front-run releverage arbitrage. This is expected and doesn't harm depositors (arbitrageurs compete, depositors benefit from faster rebalancing).
- **Oracle front-running:** If someone sees a large Pyth update in the mempool, they could trade the releverage AMM before the update. **This is a real risk on Solana.** Mitigation: Jito bundles for oracle updates + arbitrage.

### Arbitrage-Only Volume Assumption

The paper's simulations assume ALL volume is arbitrage. In reality:
- **Organic volume increases fees** — APR would be *higher* than simulated
- **But organic volume also means more slippage** — could cause leverage to drift between arbitrage events
- **Net effect:** Probably positive for depositors. The paper's estimates are conservative.

---

## 7. Competitive Analysis

### Is Anyone Building Yield Basis on Solana?

**Yield Basis (the protocol)** is being built by Michael Egorov's team, likely targeting EVM (Curve ecosystem). As of Feb 2026:
- No known Solana implementation
- The paper is public, so anyone could build it
- **First-mover advantage on Solana is available**

### Comparison with Existing IL Mitigation

| Approach | How it Works | Effectiveness | Complexity |
|----------|-------------|---------------|------------|
| **Kamino vaults** | Auto-rebalance concentrated liquidity positions | Reduces IL somewhat, doesn't eliminate | Medium |
| **Orca Whirlpool auto-compound** | Reinvest fees, rebalance ranges | Compensates for IL with fees, doesn't eliminate | Low |
| **Meteora DLMM** | Discrete bins, strategic positioning | Same IL as any AMM, just discretized | Medium |
| **Yield Basis (proposed)** | 2x leverage eliminates IL mathematically | Theoretically eliminates IL completely | Very High |

**Key differentiator:** Every other approach *mitigates* or *compensates for* IL. Yield Basis **eliminates** it mathematically. This is a categorically different value proposition.

### Would This Give MnM a Competitive Moat?

**Yes, if executed well.** Here's why:

1. **Novel primitive:** No one on Solana offers IL-free concentrated liquidity. This is a genuine innovation, not a fork.
2. **Attracts passive LPs:** The biggest barrier to AMM liquidity is IL fear. Eliminating it unlocks a huge pool of capital that currently sits in lending or staking.
3. **Composability story:** ybSOL as a yield-bearing, IL-free token is extremely compelling for DeFi composability (collateral in lending, basis for structured products).
4. **Technical moat:** The implementation is complex enough that copycats would need significant effort.
5. **Marketing moat:** "The Solana protocol that eliminated impermanent loss using Curve's founder's research" is a powerful narrative.

**Risks to the moat:**
- Curve/Yield Basis team could launch on Solana themselves
- The math works only if MnM DLMM's LP token value tracks √p closely enough — this needs validation
- If APR is negative in bear markets, the narrative collapses

---

## 8. Overall Assessment

### The Genius Parts 🧠

1. **The core math is elegant and correct.** 2x leverage on √p collateral giving linear price exposure is a beautiful result.
2. **Using an AMM for releverage instead of manual rebalancing** is the key practical insight. It converts a keeper-bot problem into an arbitrage problem, which Solana's fast block times and MEV infrastructure handle well.
3. **The virtual pool design** is clever — it hides all the complexity from end users and presents a simple swap interface.

### The Feasible Parts ✅

1. **Compute/accounts/CPI:** All within Solana's limits. No blockers.
2. **Oracle integration:** Pyth is excellent on Solana. Better than most EVM oracle situations.
3. **Arbitrage speed:** Solana's 400ms blocks + Jito bundles = faster releverage than Ethereum.
4. **Share tokens:** Standard SPL mint, straightforward.

### The Risky Parts ⚠️

1. **MnM DLMM compatibility:** The paper assumes Curve Cryptoswap's specific concentration profile. DLMM bins behave differently. **This is the single biggest technical risk** and needs simulation before committing.
2. **Borrow rate control:** The protocol MUST control borrow rates. Using external lending makes APR unpredictable.
3. **Parameter sensitivity:** The cliff between "optimal A" and "catastrophic A" (Fig. 6d) is narrow. SOL's higher volatility makes this harder.
4. **Smart contract risk:** This is a novel, complex system. Audit costs will be high, and the first implementation will likely have bugs.

### The Potentially Infeasible Parts ❌

1. **If MnM DLMM LP value doesn't track √p closely**, the entire approach fails. This must be validated empirically before any engineering work begins.
2. **Bear market economics:** If SOL/USDC pool fees drop below 8% and borrow rates stay above 10%, the system runs at a loss. Users would withdraw, creating a death spiral.

### Recommendation

**Proceed with caution, validate the foundation first.**

1. **Week 1-2:** Simulate MnM DLMM LP token value against √p for historical SOL prices. If the tracking error is >5%, stop here.
2. **Week 3-4:** Port the paper's Python simulation to use DLMM parameters instead of Cryptoswap. Compute expected APR for SOL/USDC.
3. **If simulations are positive:** Proceed to Phase 1 implementation.
4. **If simulations are marginal:** Consider whether modifying the DLMM (e.g., adding Cryptoswap-style concentration) is worth it.

This is a high-risk, high-reward play. If it works, MnM becomes the most innovative AMM on Solana. If the DLMM doesn't produce √p LP values, it's a dead end.
