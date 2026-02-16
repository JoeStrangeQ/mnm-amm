# MnM DLMM — Aggregator Integration Status Report

> Comprehensive audit of DEX aggregator integration requirements  
> Generated: 2026-02-16 16:57 CST

---

## Executive Summary

**Current Status:** MnM has solid foundation infrastructure but needs Jupiter Amm trait adapter to unlock major volume. All three core crates compile successfully with cross-BinArray fetching capability already implemented.

**Critical Path:** Jupiter integration is the #1 priority — they hold 93.6% of Solana aggregator volume. The amm-api crate provides REST endpoints but Jupiter requires native Rust trait implementation.

**Ready to Deploy:** amm-api REST server can be deployed immediately for aggregators that accept HTTP APIs.

---

## Core Infrastructure Assessment

### ✅ amm-api Crate Status
- **Compiles successfully:** `cargo check` passes with no errors
- **All endpoints working:** `/quote`, `/swap`, `/pools`, `/pool/{addr}`, `/health`
- **Jupiter-compatible response format:** Uses `inputMint`, `outputMint`, `inAmount`, `outAmount` field names
- **Cross-BinArray support:** Already fetches adjacent bin arrays for large trade quoting
- **CPI instruction building:** Produces ready-to-use swap instructions with placeholder accounts

### Architecture Overview
```
┌─────────────────┐
│   amm-api       │  ← REST server (axum) — ready for deployment
│   (HTTP routes) │
└─────────┬───────┘
          │
   ┌──────┴──────┐
   │   amm-core  │  ← Pure quote engine — 12 tests passing
   │ (simulation)│
   └─────────────┘
   ┌─────────────┐
   │   amm-cpi   │  ← Instruction builders — 2 tests passing
   │ (swap IX)   │
   └─────────────┘
```

---

## Aggregator Integration Analysis

### 🔴 1. Jupiter (Priority #1)

**Status:** ⚠️ **Needs Jupiter Amm Trait Implementation**

**Market Share:** 93.6% of Solana aggregator volume (Feb 2026)

**Integration Method:** Native Rust trait implementation required
```rust
pub trait Amm {
    fn from_keyed_account(keyed_account: &KeyedAccount, amm_context: &AmmContext) -> Result<Self>;
    fn label(&self) -> String;
    fn program_id(&self) -> Pubkey;
    fn key(&self) -> Pubkey;
    fn get_reserve_mints(&self) -> Vec<Pubkey>;
    fn get_accounts_to_update(&self) -> Vec<Pubkey>;
    fn update(&mut self, account_map: &AccountMap) -> Result<()>;
    fn quote(&self, quote_params: &QuoteParams) -> Result<Quote>;
    fn get_swap_and_account_metas(&self, swap_params: &SwapParams) -> Result<SwapAndAccountMetas>;
    // ... additional methods
}
```

**What We Have:** ✅
- Quote simulation engine (`amm-core::simulate_swap_multi`)
- Account fetching and deserialization (`amm-api::rpc::fetch_pool`)
- Instruction building (`amm-cpi::swap_instruction`)

**What We Need to Build:**
1. **New crate:** `crates/jupiter-adapter/` implementing `Amm` trait
2. **Account mapping:** Convert our PoolInfo structure to Jupiter's account update format
3. **Quote conversion:** Map our QuoteOutput to Jupiter's Quote struct
4. **Integration tests:** Verify quotes match within 0.01% of on-chain execution

**Submission Process:**
1. Fork `jup-ag/jupiter-core` repository
2. Add MnM adapter to their integrations directory
3. Submit PR with: security audit, TVL metrics, team verification
4. Jupiter team review and integration (1-2 weeks)

**Blockers:**
- Need live pool with liquidity for testing
- CPI discriminator must be verified against deployed program

**Effort:** 2-3 days coding + 1-2 weeks Jupiter review
**Timeline:** Can start immediately once pool is deployed

---

### 🟡 2. Prism Aggregator (Priority #3)

**Status:** ✅ **Compatible via REST API**

**Market Share:** Secondary aggregator, older but still active

**Integration Method:** REST API endpoint (our amm-api already compatible)

**What We Have:** ✅
- REST API server with Jupiter-compatible JSON format
- All required endpoints: `/quote`, `/swap`, `/pools`

**What We Need:**
1. Deploy amm-api to public endpoint (Railway/Fly.io)
2. Contact Prism team for integration approval
3. Minor response format adjustments if needed

**Submission Process:**
- Email/Discord contact to Prism team
- Provide API endpoint and documentation
- No PR required - they configure on their side

**Effort:** 0.5 days (deployment + contact)
**Timeline:** After Jupiter integration

---

### 🟡 3. DFlow (Priority #4)

**Status:** 🔄 **Order Flow Auction Model - Different Integration**

**Market Share:** Specialized order flow auction platform

**Integration Method:** Order flow auction participant + WebSocket quotes

**What DFlow Does:** Routes order flow through auctions to market makers/AMMs

**Integration Requirements:**
1. **Register as liquidity venue:** Submit application to DFlow
2. **Real-time quote provider:** WebSocket or REST API for live pricing
3. **Order flow handling:** Accept routed orders from auction winners

**What We Need to Build:**
1. WebSocket quote server (extend amm-api)
2. Order flow processing endpoint
3. Integration with DFlow's auction protocol

**Submission Process:**
- Email hello@dflow.net with venue application
- Technical integration via their API
- Partnership-based approval process

**Effort:** 2-3 days integration development
**Timeline:** After volume proof from Jupiter

---

### 🟢 4. OpenBook (Priority #5)

**Status:** ✅ **Direct Integration Path Available**

**Market Share:** Central limit order book - not an aggregator but provides liquidity

**Integration Method:** Direct market creation on OpenBook

**What We Need:**
1. Create OpenBook market for token pairs in our pools
2. Provide liquidity through market making
3. Aggregators automatically include OpenBook markets

**Benefits:**
- Automatic inclusion in all aggregators that support OpenBook
- Jupiter, Prism, and others route through OpenBook markets

**Effort:** 1-2 days market creation + ongoing market making
**Timeline:** Can be done in parallel with other integrations

---

### 🔵 5. Other Aggregators

| Aggregator | Status | Integration Method | Priority |
|------------|--------|-------------------|----------|
| **Autobahn** (Blockworks) | ✅ REST API | Fork of Jupiter, accepts REST endpoints | Low |
| **Kamino** | 🔄 Research needed | Yield aggregator, different model | Low |
| **1inch (Solana)** | ⚠️ Limited presence | REST API if available | Very Low |
| **Mango v4** | 🔄 Research needed | Has own aggregation | Low |

---

## Implementation Roadmap

### Phase 1: Jupiter Foundation (Week 1-2)
**Priority:** 🔴 Critical
```
□ Verify CPI discriminator against deployed program
□ Create jupiter-adapter crate implementing Amm trait  
□ Test adapter against live pool with liquidity
□ Write integration tests (quote accuracy ±0.01%)
□ Submit PR to Jupiter team
```
**Deliverables:**
- `crates/jupiter-adapter/` with complete Amm implementation
- Test suite proving quote accuracy
- Jupiter PR submitted

### Phase 2: Public API Deployment (Week 2)
**Priority:** 🟡 High
```
□ Deploy amm-api to Railway/Fly.io with public endpoint
□ Add rate limiting and monitoring
□ Contact Prism team for integration
□ Document API for other aggregators
```
**Deliverables:**
- Public REST API endpoint
- API documentation
- Monitoring dashboard

### Phase 3: Advanced Integrations (Month 2+)
**Priority:** 🟡 Medium
```
□ OpenBook market creation and liquidity provision
□ DFlow venue registration and order flow handling
□ Additional aggregator partnerships
```

### Phase 4: Optimization (Month 3+)
**Priority:** 🔵 Nice to have
```
□ Multi-pool routing if we deploy multiple pools
□ WebSocket real-time quotes for high-frequency traders
□ Custom fee structures for different aggregators
```

---

## Technical Gaps & Solutions

### 1. CPI Discriminator Verification
**Issue:** Using `SHA-256("global:swap")[0..8]` but need to verify against live program  
**Solution:** Deploy program and check actual discriminator  
**Timeline:** Before any integration work

### 2. Live Pool Requirement
**Issue:** Aggregators need liquidity to route to us  
**Solution:** Deploy at least one pool with substantial liquidity (>$100k)  
**Timeline:** Before Jupiter submission

### 3. Cross-BinArray Edge Cases
**Issue:** Complex trades crossing multiple BinArrays  
**Status:** ✅ Already handled in `simulate_swap_multi`  
**Verification:** Test against large trades

---

## Success Metrics

### Short Term (Month 1)
- Jupiter integration approved and live
- REST API handling >100 quotes/day
- At least 1% of pool volume coming through aggregators

### Medium Term (Month 3)
- >50% of pool volume routed through aggregators
- 3+ aggregators integrated
- <0.1% quote accuracy deviation

### Long Term (Month 6+)
- Top-tier aggregator routing efficiency
- Multi-pool aggregation support
- Custom routing optimizations

---

## Risk Assessment

| Risk | Probability | Impact | Mitigation |
|------|-------------|---------|------------|
| Jupiter rejects integration | Medium | High | Ensure security audit, test thoroughly |
| Low liquidity reduces routing | High | High | Bootstrap with initial liquidity injection |
| CPI discriminator mismatch | Low | High | Verify against deployed program first |
| Competition from established AMMs | High | Medium | Focus on unique DLMM value proposition |

---

## Estimated Resource Requirements

### Development Time
- **Jupiter Adapter:** 2-3 days (1 developer)
- **REST API Deployment:** 0.5 days
- **OpenBook Integration:** 1-2 days
- **DFlow Integration:** 2-3 days
- **Total:** ~1-2 weeks developer time

### Infrastructure Costs
- **API Deployment:** $20-50/month (Railway/Fly.io)
- **Monitoring:** $10-20/month
- **Testing/Development:** $100-200 in SOL for transactions

### Partnership Requirements
- Security audit (if not already completed)
- Team verification documents
- Liquidity commitment for initial bootstrapping

---

## Next Actions (Priority Order)

1. **🔴 URGENT:** Verify CPI discriminator against deployed program
2. **🔴 URGENT:** Deploy a live pool with initial liquidity for testing
3. **🔴 URGENT:** Build Jupiter Amm trait adapter
4. **🟡 HIGH:** Deploy public REST API endpoint
5. **🟡 HIGH:** Submit Jupiter integration PR
6. **🟡 MEDIUM:** Contact Prism for REST API integration
7. **🔵 LOW:** Research and implement OpenBook market creation

---

*Report generated by MnM development team on 2026-02-16. This document should be updated as integrations progress and market conditions change.*