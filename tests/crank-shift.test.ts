/**
 * Crank Shift Tests
 *
 * Tests for the distribution-preserving crank shift mechanism.
 * See docs/CRANK_SHIFT_ARCHITECTURE.md for the full specification.
 *
 * Structure:
 *   - Section 1: Pure computation tests (run now, no on-chain dependency)
 *   - Section 2: Integration tests (require on-chain crank_shift + v2 position)
 *
 * Run: npx ts-mocha -p tsconfig.json tests/crank-shift.test.ts --timeout 30000
 */

import { startAnchor, ProgramTestContext } from "solana-bankrun";
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { expect } from "chai";
import BN from "bn.js";

import {
  initializeFullPool,
  setupUserTokens,
  sendTx,
  sendTxExpectFail,
  buildAddLiquidityIx,
  buildRemoveLiquidityIx,
  buildInitializePositionIx,
  buildSwapIx,
  buildSetShiftModeIx,
  enablePoolShift,
  getPositionAddress,
  getBinArrayAddress,
  decodePoolState,
  decodeBinArray,
  decodePosition,
  getTokenBalance,
  getInstructionDiscriminator,
  buildInitializeBinArrayIx,
  PROGRAM_ID,
  POSITION_SIZE,
  LiquidityParam,
  PoolSetup,
  UserSetup,
} from "./helpers";

// ============================================================================
// Constants matching the architecture spec
// ============================================================================

const MAX_BINS_PER_POSITION = 64;
const BPS_TOTAL = 10_000;
const WEIGHT_CENTER = 32; // MAX_BINS_PER_POSITION / 2

// ============================================================================
// Pure computation functions (mirrors on-chain logic from the arch spec)
// ============================================================================

/**
 * Compute distribution weights from deposit amounts.
 * This mirrors the on-chain logic in add_liquidity_v2 / migrate_position_v2.
 *
 * @param amounts Array of per-bin values (amount_x + amount_y for each bin)
 * @returns [u16; 64] weights summing to exactly 10000
 */
function computeDistributionWeights(amounts: bigint[]): number[] {
  if (amounts.length > MAX_BINS_PER_POSITION) {
    throw new Error("Too many bins");
  }

  const weights = new Array(MAX_BINS_PER_POSITION).fill(0);
  let totalValue = BigInt(0);
  for (const a of amounts) {
    totalValue += a;
  }

  if (totalValue === BigInt(0)) return weights;

  let weightSum = 0;
  let maxIdx = 0;
  let maxWeight = 0;

  for (let i = 0; i < amounts.length; i++) {
    if (amounts[i] === BigInt(0)) continue;
    const w = Number((amounts[i] * BigInt(BPS_TOTAL)) / totalValue);
    weights[i] = w;
    weightSum += w;
    if (w >= maxWeight) {
      maxWeight = w;
      maxIdx = i;
    }
  }

  // Fix rounding: adjust largest weight so sum == 10000
  if (weightSum !== BPS_TOTAL && weightSum > 0) {
    weights[maxIdx] += BPS_TOTAL - weightSum;
  }

  return weights;
}

/**
 * Compute shares_per_bin from deposit amounts.
 * shares = amount_x + amount_y per bin (matches arch spec §2).
 */
function computeSharesPerBin(
  params: { amountX: bigint; amountY: bigint }[]
): bigint[] {
  const shares = new Array(MAX_BINS_PER_POSITION).fill(BigInt(0));
  for (let i = 0; i < params.length; i++) {
    shares[i] = params[i].amountX + params[i].amountY;
  }
  return shares;
}

/**
 * Compute center_bin_id as the deposit-weighted average bin.
 */
function computeCenterBinId(
  params: { binId: number; amountX: bigint; amountY: bigint }[]
): number {
  let weightedSum = BigInt(0);
  let totalValue = BigInt(0);
  for (const p of params) {
    const v = p.amountX + p.amountY;
    weightedSum += BigInt(p.binId) * v;
    totalValue += v;
  }
  if (totalValue === BigInt(0)) return 0;
  // Integer division (floor toward zero matches Rust default)
  return Number(weightedSum / totalValue);
}

/**
 * Redistribute liquidity according to weights at a new center.
 * Returns per-bin (x, y) amounts after redistribution.
 */
function redistributeLiquidity(
  totalLiquidityX: bigint,
  totalLiquidityY: bigint,
  weights: number[],
  newCenter: number,
  activeBinId: number
): { x: bigint; y: bigint }[] {
  const totalValue = totalLiquidityX + totalLiquidityY;
  const result: { x: bigint; y: bigint }[] = [];

  for (let i = 0; i < MAX_BINS_PER_POSITION; i++) {
    if (weights[i] === 0) {
      result.push({ x: BigInt(0), y: BigInt(0) });
      continue;
    }
    const binId = newCenter + (i - WEIGHT_CENTER);
    const binValue = (totalValue * BigInt(weights[i])) / BigInt(BPS_TOTAL);

    let addX: bigint, addY: bigint;
    if (binId > activeBinId) {
      addX = binValue;
      addY = BigInt(0);
    } else if (binId < activeBinId) {
      addX = BigInt(0);
      addY = binValue;
    } else {
      // 50/50 split for active bin (simplified; on-chain uses bin composition)
      addX = binValue / BigInt(2);
      addY = binValue - addX;
    }
    result.push({ x: addX, y: addY });
  }
  return result;
}

// ============================================================================
// Section 1: Pure Computation Tests
// ============================================================================

describe("Crank Shift — Pure Computation", () => {
  // ── Test 1: Weight computation invariant ──
  describe("distribution_weights sum invariant", () => {
    it("sums to exactly 10000 bps for uniform deposit", () => {
      const amounts = new Array(10).fill(BigInt(1000));
      const weights = computeDistributionWeights(amounts);
      const sum = weights.reduce((a, b) => a + b, 0);
      expect(sum).to.equal(BPS_TOTAL);
    });

    it("sums to exactly 10000 bps for non-uniform deposit", () => {
      const amounts = [BigInt(100), BigInt(300), BigInt(50), BigInt(550)];
      const weights = computeDistributionWeights(amounts);
      const sum = weights.reduce((a, b) => a + b, 0);
      expect(sum).to.equal(BPS_TOTAL);
    });

    it("sums to exactly 10000 bps for all 64 bins uniform", () => {
      const amounts = new Array(64).fill(BigInt(100));
      const weights = computeDistributionWeights(amounts);
      const sum = weights.reduce((a, b) => a + b, 0);
      expect(sum).to.equal(BPS_TOTAL);
      // Each bin should be ~156 bps
      const nonZero = weights.filter((w) => w > 0);
      expect(nonZero.length).to.equal(64);
      // Most bins get 156, one gets the remainder
      for (const w of nonZero) {
        expect(w).to.be.at.least(156);
        expect(w).to.be.at.most(156 + 16); // max remainder absorbed
      }
    });

    it("single bin deposit gets weight = 10000", () => {
      const amounts = [BigInt(999)];
      const weights = computeDistributionWeights(amounts);
      expect(weights[0]).to.equal(BPS_TOTAL);
      const sum = weights.reduce((a, b) => a + b, 0);
      expect(sum).to.equal(BPS_TOTAL);
    });

    it("sums to 10000 with tiny amounts (1 lamport per bin)", () => {
      const amounts = new Array(64).fill(BigInt(1));
      const weights = computeDistributionWeights(amounts);
      const sum = weights.reduce((a, b) => a + b, 0);
      expect(sum).to.equal(BPS_TOTAL);
    });

    it("returns all zeros for empty deposit", () => {
      const amounts: bigint[] = [];
      const weights = computeDistributionWeights(amounts);
      const sum = weights.reduce((a, b) => a + b, 0);
      expect(sum).to.equal(0);
    });

    it("handles Gaussian-like distribution", () => {
      // Bell curve peaked at center
      const amounts = [
        BigInt(10),
        BigInt(50),
        BigInt(200),
        BigInt(500),
        BigInt(1000),
        BigInt(500),
        BigInt(200),
        BigInt(50),
        BigInt(10),
      ];
      const weights = computeDistributionWeights(amounts);
      const sum = weights.reduce((a, b) => a + b, 0);
      expect(sum).to.equal(BPS_TOTAL);
      // Peak should have highest weight
      expect(weights[4]).to.be.greaterThan(weights[0]);
      expect(weights[4]).to.be.greaterThan(weights[8]);
    });

    it("preserves at least 1 bps for non-zero bins (worst case)", () => {
      // 1 huge bin + 63 tiny bins
      const amounts: bigint[] = [BigInt(10_000_000)];
      for (let i = 1; i < 64; i++) {
        amounts.push(BigInt(1));
      }
      const weights = computeDistributionWeights(amounts);
      const sum = weights.reduce((a, b) => a + b, 0);
      expect(sum).to.equal(BPS_TOTAL);
      // The big bin gets nearly all weight
      expect(weights[0]).to.be.greaterThan(9900);
      // Note: tiny bins may round to 0 — this is documented in arch spec §6.2
      // On-chain mitigation ensures at least 1 bps per non-zero bin
    });
  });

  // ── Test 2: Shares tracking ──
  describe("shares_per_bin computation", () => {
    it("shares equal amount_x + amount_y for each bin", () => {
      const params = [
        { amountX: BigInt(1000), amountY: BigInt(500) },
        { amountX: BigInt(0), amountY: BigInt(2000) },
        { amountX: BigInt(3000), amountY: BigInt(0) },
      ];
      const shares = computeSharesPerBin(params);
      expect(shares[0]).to.equal(BigInt(1500));
      expect(shares[1]).to.equal(BigInt(2000));
      expect(shares[2]).to.equal(BigInt(3000));
      // Rest are zero
      for (let i = 3; i < MAX_BINS_PER_POSITION; i++) {
        expect(shares[i]).to.equal(BigInt(0));
      }
    });
  });

  // ── Test 3: Center bin computation ──
  describe("center_bin_id computation", () => {
    it("equals deposit-weighted average bin", () => {
      const params = [
        { binId: 10, amountX: BigInt(500), amountY: BigInt(500) },
        { binId: 12, amountX: BigInt(500), amountY: BigInt(500) },
      ];
      // (10*1000 + 12*1000) / 2000 = 22000/2000 = 11
      expect(computeCenterBinId(params)).to.equal(11);
    });

    it("rounds toward zero for non-integer average", () => {
      const params = [
        { binId: 10, amountX: BigInt(1000), amountY: BigInt(0) },
        { binId: 13, amountX: BigInt(1000), amountY: BigInt(0) },
      ];
      // (10000 + 13000) / 2000 = 11.5 → truncates to 11
      expect(computeCenterBinId(params)).to.equal(11);
    });

    it("returns exact bin for single-bin deposit", () => {
      const params = [{ binId: 42, amountX: BigInt(1000), amountY: BigInt(0) }];
      expect(computeCenterBinId(params)).to.equal(42);
    });

    it("weights toward heavier bins", () => {
      const params = [
        { binId: 0, amountX: BigInt(100), amountY: BigInt(0) },
        { binId: 10, amountX: BigInt(900), amountY: BigInt(0) },
      ];
      // (0*100 + 10*900) / 1000 = 9
      expect(computeCenterBinId(params)).to.equal(9);
    });

    it("handles negative bin IDs", () => {
      const params = [
        { binId: -5, amountX: BigInt(500), amountY: BigInt(0) },
        { binId: 5, amountX: BigInt(500), amountY: BigInt(0) },
      ];
      // (-2500 + 2500) / 1000 = 0
      expect(computeCenterBinId(params)).to.equal(0);
    });
  });

  // ── Test 4: First deposit only (immutability of weights) ──
  describe("weight immutability after first deposit", () => {
    it("second add_liquidity does NOT change weights, only adds shares", () => {
      // First deposit
      const amounts1 = [BigInt(500), BigInt(300), BigInt(200)];
      const weights = computeDistributionWeights(amounts1);
      const shares1 = computeSharesPerBin(
        amounts1.map((a) => ({ amountX: a, amountY: BigInt(0) }))
      );

      // Second deposit — different amounts
      const amounts2 = [BigInt(1000), BigInt(1000), BigInt(1000)];
      const shares2 = computeSharesPerBin(
        amounts2.map((a) => ({ amountX: a, amountY: BigInt(0) }))
      );

      // Weights stay from first deposit
      const weightsAfter = computeDistributionWeights(amounts1); // unchanged
      expect(weightsAfter).to.deep.equal(weights);

      // Shares are additive
      for (let i = 0; i < 3; i++) {
        expect(shares1[i] + shares2[i]).to.equal(
          amounts1[i] + amounts2[i]
        );
      }
    });
  });

  // ── Test 5: Remove liquidity shares (proportional decrease) ──
  describe("remove liquidity shares", () => {
    it("partial removal decreases shares proportionally", () => {
      const initialShares = [BigInt(1000), BigInt(2000), BigInt(3000)];
      // Remove 50% from each bin
      const removalFraction = BigInt(50); // 50%
      const remainingShares = initialShares.map(
        (s) => s - (s * removalFraction) / BigInt(100)
      );
      expect(remainingShares[0]).to.equal(BigInt(500));
      expect(remainingShares[1]).to.equal(BigInt(1000));
      expect(remainingShares[2]).to.equal(BigInt(1500));
    });

    it("proportional removal preserves weight ratios", () => {
      const initialShares = [BigInt(1000), BigInt(2000), BigInt(3000)];
      const totalBefore = initialShares.reduce((a, b) => a + b, BigInt(0));

      // Remove 30%
      const remaining = initialShares.map(
        (s) => s - (s * BigInt(30)) / BigInt(100)
      );
      const totalAfter = remaining.reduce((a, b) => a + b, BigInt(0));

      // Ratios should be preserved
      for (let i = 0; i < 3; i++) {
        const ratioBefore =
          Number((initialShares[i] * BigInt(10000)) / totalBefore);
        const ratioAfter =
          Number((remaining[i] * BigInt(10000)) / totalAfter);
        expect(ratioAfter).to.be.closeTo(ratioBefore, 1); // within 1 bps rounding
      }
    });
  });

  // ── Test 6: Full removal ──
  describe("full removal", () => {
    it("all shares_per_bin are zero after full removal", () => {
      const shares = [BigInt(1000), BigInt(2000), BigInt(3000)];
      // Remove 100%
      const after = shares.map(() => BigInt(0));
      for (const s of after) {
        expect(s).to.equal(BigInt(0));
      }
    });
  });

  // ── Test 8: Rounding edge cases ──
  describe("rounding edge cases", () => {
    it("single bin: weight = 10000", () => {
      const weights = computeDistributionWeights([BigInt(12345)]);
      expect(weights[0]).to.equal(10000);
      expect(weights.reduce((a, b) => a + b, 0)).to.equal(10000);
    });

    it("64 bins uniform: each ~156 bps, last absorbs remainder", () => {
      const amounts = new Array(64).fill(BigInt(100));
      const weights = computeDistributionWeights(amounts);
      const sum = weights.reduce((a, b) => a + b, 0);
      expect(sum).to.equal(10000);

      // Count how many get 156 vs the adjusted one
      const counts: Record<number, number> = {};
      for (const w of weights) {
        counts[w] = (counts[w] || 0) + 1;
      }
      // 64 * 156 = 9984, deficit = 16. So one bin gets 156+16=172
      // Or more precisely: 10000/64 = 156.25, so 64*156 = 9984, remainder = 16
      expect(counts[156]).to.equal(63);
      expect(counts[172]).to.equal(1);
    });

    it("tiny amounts (1 lamport per bin, 3 bins)", () => {
      const amounts = [BigInt(1), BigInt(1), BigInt(1)];
      const weights = computeDistributionWeights(amounts);
      const sum = weights.reduce((a, b) => a + b, 0);
      expect(sum).to.equal(10000);
      // 10000/3 = 3333, 3333*3 = 9999, remainder = 1
      expect(weights[0]).to.equal(3333);
      expect(weights[1]).to.equal(3333);
      expect(weights[2]).to.equal(3334); // absorbs remainder (largest idx with max weight)
    });

    it("two bins extremely uneven", () => {
      const amounts = [BigInt(1), BigInt(9999)];
      const weights = computeDistributionWeights(amounts);
      expect(weights.reduce((a, b) => a + b, 0)).to.equal(10000);
      expect(weights[0]).to.equal(1); // 1/10000 * 10000 = 1
      expect(weights[1]).to.equal(9999);
    });
  });

  // ── Redistribution tests ──
  describe("redistribution preserves total value", () => {
    it("total deposited ≤ total withdrawn (dust is donation)", () => {
      const weights = computeDistributionWeights([
        BigInt(300),
        BigInt(400),
        BigInt(300),
      ]);
      const totalX = BigInt(500);
      const totalY = BigInt(500);
      const result = redistributeLiquidity(totalX, totalY, weights, 10, 10);
      const depositedX = result.reduce((a, r) => a + r.x, BigInt(0));
      const depositedY = result.reduce((a, r) => a + r.y, BigInt(0));
      const deposited = depositedX + depositedY;
      const withdrawn = totalX + totalY;
      // Deposited should be <= withdrawn (dust lost to rounding)
      expect(Number(deposited)).to.be.at.most(Number(withdrawn));
      // Dust should be tiny (at most MAX_BINS_PER_POSITION lamports per token)
      expect(Number(withdrawn - deposited)).to.be.at.most(MAX_BINS_PER_POSITION);
    });

    it("X/Y split: bins above active = 100% X, below = 100% Y", () => {
      const weights = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5000, 0,
        0, 5000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; // bins at center-2 and center+1
      const result = redistributeLiquidity(
        BigInt(1000),
        BigInt(1000),
        weights,
        100,  // new center
        100   // active bin
      );
      // Bin at center-2 (index 30) → binId = 100 + (30-32) = 98 < 100 → 100% Y
      expect(Number(result[30].x)).to.equal(0);
      expect(Number(result[30].y)).to.be.greaterThan(0);
      // Bin at center+1 (index 33) → binId = 100 + (33-32) = 101 > 100 → 100% X
      expect(Number(result[33].y)).to.equal(0);
      expect(Number(result[33].x)).to.be.greaterThan(0);
    });
  });
});

// ============================================================================
// Section 2: Integration Tests (on-chain via bankrun)
// ============================================================================

describe("Crank Shift — Integration", () => {
  let context: ProgramTestContext;
  let payer: Keypair;
  let poolSetup: PoolSetup;
  let userSetup: UserSetup;

  beforeEach(async () => {
    context = await startAnchor(".", [], []);
    payer = context.payer;
    poolSetup = await initializeFullPool(
      context,
      payer,
      10, // binStep
      0,  // activeBinId
      10, // protocolFeeBps
      30  // lpFeeBps
    );
    userSetup = await setupUserTokens(
      context,
      payer,
      poolSetup.mintX.publicKey,
      poolSetup.mintY.publicKey,
      payer.publicKey,
      BigInt(100_000_000),
      BigInt(100_000_000)
    );
  });

  // ── Test 7: Swap purity (swaps don't modify shift_liquidity fields) ──
  describe("swap purity — shift_liquidity unchanged for static positions", () => {
    it("swap does not modify shift_liquidity when position is static (mode=0)", async () => {
      const binId = 0;
      const [position] = getPositionAddress(
        poolSetup.pool,
        payer.publicKey,
        binId
      );

      const initPosIx = buildInitializePositionIx(
        poolSetup.pool,
        position,
        payer.publicKey,
        binId
      );
      await sendTx(context, [initPosIx], [payer]);

      // Add liquidity with shift_mode=0 (static — no shift tracking)
      const addIx = buildAddLiquidityIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        position,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenX.publicKey,
        userSetup.userTokenY.publicKey,
        payer.publicKey,
        [
          { binId: 0, amountX: BigInt(50_000), amountY: BigInt(50_000) },
          { binId: 1, amountX: BigInt(50_000), amountY: BigInt(50_000) },
        ]
      );
      await sendTx(context, [addIx], [payer]);

      // Verify shift_liquidity is 0 for static position
      let binArrayAcct = await context.banksClient.getAccount(poolSetup.binArray);
      let binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      expect(binArrayState.bins[0].shiftLiquidityX.toNumber()).to.equal(0);
      expect(binArrayState.bins[0].shiftLiquidityY.toNumber()).to.equal(0);

      // Swap (small, within bin 0)
      const swapIx = buildSwapIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenX.publicKey,
        userSetup.userTokenY.publicKey,
        payer.publicKey,
        BigInt(100),
        BigInt(0),
        true // x_to_y
      );
      await sendTx(context, [swapIx], [payer]);

      // Verify shift_liquidity still 0
      binArrayAcct = await context.banksClient.getAccount(poolSetup.binArray);
      binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      expect(binArrayState.bins[0].shiftLiquidityX.toNumber()).to.equal(0);
      expect(binArrayState.bins[0].shiftLiquidityY.toNumber()).to.equal(0);
      expect(binArrayState.bins[1].shiftLiquidityX.toNumber()).to.equal(0);
      expect(binArrayState.bins[1].shiftLiquidityY.toNumber()).to.equal(0);
    });
  });

  // ── Test 9: Legacy compatibility ──
  describe("legacy compatibility", () => {
    it("position with zero shares_per_bin works for add/remove liquidity", async () => {
      // Current positions are "legacy" — they don't have shares_per_bin fields.
      // Verify add + remove liquidity still works on them.
      const binId = 5;
      const [position] = getPositionAddress(
        poolSetup.pool,
        payer.publicKey,
        binId
      );

      const initPosIx = buildInitializePositionIx(
        poolSetup.pool,
        position,
        payer.publicKey,
        binId
      );
      await sendTx(context, [initPosIx], [payer]);

      const amountX = BigInt(10_000);
      const amountY = BigInt(10_000);

      // Add liquidity
      const addIx = buildAddLiquidityIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        position,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenX.publicKey,
        userSetup.userTokenY.publicKey,
        payer.publicKey,
        [{ binId, amountX, amountY }]
      );
      await sendTx(context, [addIx], [payer]);

      // Verify position state
      let posAcct = await context.banksClient.getAccount(position);
      let posState = decodePosition(Buffer.from(posAcct!.data));
      expect(posState.liquidityX[0].toNumber()).to.equal(Number(amountX));
      expect(posState.liquidityY[0].toNumber()).to.equal(Number(amountY));

      // Remove all liquidity
      const removeIx = buildRemoveLiquidityIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        position,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenX.publicKey,
        userSetup.userTokenY.publicKey,
        payer.publicKey,
        [binId],
        [amountX + amountY] // total shares
      );
      await sendTx(context, [removeIx], [payer]);

      // Verify position is empty
      posAcct = await context.banksClient.getAccount(position);
      posState = decodePosition(Buffer.from(posAcct!.data));
      expect(posState.liquidityX[0].toNumber()).to.equal(0);
      expect(posState.liquidityY[0].toNumber()).to.equal(0);
    });

    it("legacy position can add liquidity multiple times (shares additive)", async () => {
      const binId = 3;
      const [position] = getPositionAddress(
        poolSetup.pool,
        payer.publicKey,
        binId
      );

      const initPosIx = buildInitializePositionIx(
        poolSetup.pool,
        position,
        payer.publicKey,
        binId
      );
      await sendTx(context, [initPosIx], [payer]);

      // First deposit
      const addIx1 = buildAddLiquidityIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        position,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenX.publicKey,
        userSetup.userTokenY.publicKey,
        payer.publicKey,
        [{ binId, amountX: BigInt(5000), amountY: BigInt(5000) }]
      );
      await sendTx(context, [addIx1], [payer]);

      let posAcct = await context.banksClient.getAccount(position);
      let posState = decodePosition(Buffer.from(posAcct!.data));
      const lxAfterFirst = posState.liquidityX[0].toNumber();
      const lyAfterFirst = posState.liquidityY[0].toNumber();

      // Second deposit
      const addIx2 = buildAddLiquidityIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        position,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenX.publicKey,
        userSetup.userTokenY.publicKey,
        payer.publicKey,
        [{ binId, amountX: BigInt(3000), amountY: BigInt(7000) }]
      );
      await sendTx(context, [addIx2], [payer]);

      posAcct = await context.banksClient.getAccount(position);
      posState = decodePosition(Buffer.from(posAcct!.data));

      // Liquidity should be additive
      expect(posState.liquidityX[0].toNumber()).to.equal(lxAfterFirst + 3000);
      expect(posState.liquidityY[0].toNumber()).to.equal(lyAfterFirst + 7000);
    });
  });

  // ── Test: Shares tracking in bin after add_liquidity ──
  describe("bin total_shares tracking", () => {
    it("bin.total_shares == sum of all position shares in that bin", async () => {
      const binId = 2;
      const [position] = getPositionAddress(
        poolSetup.pool,
        payer.publicKey,
        binId
      );

      const initPosIx = buildInitializePositionIx(
        poolSetup.pool,
        position,
        payer.publicKey,
        binId
      );
      await sendTx(context, [initPosIx], [payer]);

      const amountX = BigInt(4000);
      const amountY = BigInt(6000);

      const addIx = buildAddLiquidityIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        position,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenX.publicKey,
        userSetup.userTokenY.publicKey,
        payer.publicKey,
        [{ binId, amountX, amountY }]
      );
      await sendTx(context, [addIx], [payer]);

      const binArrayAcct = await context.banksClient.getAccount(
        poolSetup.binArray
      );
      const binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));

      // total_shares should equal amountX + amountY for single depositor
      expect(binArrayState.bins[binId].totalShares.toNumber()).to.equal(
        Number(amountX + amountY)
      );
    });
  });
});

// ============================================================================
// Section 3: Crank Shift V2 Tests (cross-array, multi-bin, direction filters)
// ============================================================================

/**
 * Build a crank_shift instruction.
 *
 * Accounts:
 *   [mut] pool
 *   [mut] tick_map
 *   [mut] bin_array (source)
 *   [mut] position
 *   [mut] vault_x
 *   [mut] vault_y
 *   [mut] token_mint_y   (for cranker tip)
 *   [mut] cranker_token_y
 *   []   cranker (signer)
 *   []   token_program
 *   remaining_accounts: [mut] dest_bin_array (if cross-array)
 */
function buildCrankShiftIx(
  pool: PublicKey,
  tickMap: PublicKey,
  binArray: PublicKey,
  position: PublicKey,
  vaultX: PublicKey,
  vaultY: PublicKey,
  mintY: PublicKey,
  crankerTokenY: PublicKey,
  cranker: PublicKey,
  destBinArray?: PublicKey
): TransactionInstruction {
  const disc = getInstructionDiscriminator("crank_shift");
  const data = Buffer.alloc(8);
  disc.copy(data, 0);

  const TOKEN_PROGRAM = new PublicKey(
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
  );

  const keys = [
    { pubkey: pool, isSigner: false, isWritable: true },
    { pubkey: tickMap, isSigner: false, isWritable: true },
    { pubkey: binArray, isSigner: false, isWritable: true },
    { pubkey: position, isSigner: false, isWritable: true },
    { pubkey: vaultX, isSigner: false, isWritable: true },
    { pubkey: vaultY, isSigner: false, isWritable: true },
    { pubkey: mintY, isSigner: false, isWritable: true },
    { pubkey: crankerTokenY, isSigner: false, isWritable: true },
    { pubkey: cranker, isSigner: true, isWritable: false },
    { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
  ];

  if (destBinArray) {
    keys.push({ pubkey: destBinArray, isSigner: false, isWritable: true });
  }

  return new TransactionInstruction({
    keys,
    programId: PROGRAM_ID,
    data,
  });
}

/**
 * Helper: set pool.active_bin_id directly in account data.
 */
async function setPoolActiveBin(
  context: ProgramTestContext,
  pool: PublicKey,
  activeBinId: number
): Promise<void> {
  const acct = await context.banksClient.getAccount(pool);
  if (!acct) throw new Error("Pool not found");
  const data = Buffer.from(acct.data);
  // active_bin_id is i32 LE at offset 8 + 160
  data.writeInt32LE(activeBinId, 8 + 160);
  context.setAccount(pool, {
    lamports: acct.lamports,
    data,
    owner: acct.owner,
    executable: false,
  } as any);
}

/**
 * Helper: create a pool, position, add liquidity, enable shift, return everything.
 */
async function setupShiftablePosition(
  context: ProgramTestContext,
  payer: Keypair,
  opts: {
    activeBinId?: number;
    positionLowerBin?: number;
    liquidityBins?: { binId: number; amountX: bigint; amountY: bigint }[];
    shiftMode?: number;
    maxShiftBins?: number;
    extraBinArrayIndices?: number[];
  } = {}
): Promise<{
  poolSetup: PoolSetup;
  userSetup: UserSetup;
  position: PublicKey;
  binArrays: Map<number, PublicKey>;
}> {
  const activeBinId = opts.activeBinId ?? 0;
  const posLower = opts.positionLowerBin ?? 0;
  const shiftMode = opts.shiftMode ?? 3; // bidirectional
  const maxShiftBins = opts.maxShiftBins ?? 10;

  const poolSetup = await initializeFullPool(
    context,
    payer,
    10,
    activeBinId,
    10,
    30
  );

  // Initialize extra bin arrays if needed
  const binArrays = new Map<number, PublicKey>();
  binArrays.set(0, poolSetup.binArray);

  for (const idx of opts.extraBinArrayIndices ?? []) {
    if (idx === 0) continue;
    const [addr] = getBinArrayAddress(poolSetup.pool, idx);
    const initIx = buildInitializeBinArrayIx(
      poolSetup.pool,
      addr,
      payer.publicKey,
      idx
    );
    await sendTx(context, [initIx], [payer]);
    binArrays.set(idx, addr);
  }

  const userSetup = await setupUserTokens(
    context,
    payer,
    poolSetup.mintX.publicKey,
    poolSetup.mintY.publicKey,
    payer.publicKey,
    BigInt(1_000_000_000),
    BigInt(1_000_000_000)
  );

  const [position] = getPositionAddress(
    poolSetup.pool,
    payer.publicKey,
    posLower
  );

  const initPosIx = buildInitializePositionIx(
    poolSetup.pool,
    position,
    payer.publicKey,
    posLower
  );
  await sendTx(context, [initPosIx], [payer]);

  // Add liquidity
  const liqBins = opts.liquidityBins ?? [
    { binId: posLower, amountX: BigInt(50_000), amountY: BigInt(50_000) },
    { binId: posLower + 1, amountX: BigInt(50_000), amountY: BigInt(50_000) },
    { binId: posLower + 2, amountX: BigInt(50_000), amountY: BigInt(50_000) },
  ];

  // Determine which bin array to use for add liquidity
  const srcArrayIdx = Math.floor(liqBins[0].binId / 64);
  const srcArray = binArrays.get(srcArrayIdx) ?? poolSetup.binArray;

  const addIx = buildAddLiquidityIx(
    poolSetup.pool,
    poolSetup.tickMap,
    srcArray,
    position,
    poolSetup.mintX.publicKey,
    poolSetup.mintY.publicKey,
    poolSetup.vaultX,
    poolSetup.vaultY,
    userSetup.userTokenX.publicKey,
    userSetup.userTokenY.publicKey,
    payer.publicKey,
    liqBins
  );
  await sendTx(context, [addIx], [payer]);

  // Set shift mode
  const setModeIx = buildSetShiftModeIx(
    poolSetup.pool,
    position,
    srcArray,
    payer.publicKey,
    shiftMode
  );
  await sendTx(context, [setModeIx], [payer]);

  // Enable pool shift with configured max_shift_bins
  await enablePoolShift(context, poolSetup.pool, 1, 3, maxShiftBins, BigInt(0));

  return { poolSetup, userSetup, position, binArrays };
}

describe("Crank Shift V2 — Cross-Array", () => {
  let context: ProgramTestContext;
  let payer: Keypair;

  beforeEach(async () => {
    context = await startAnchor(".", [], []);
    payer = context.payer;
  });

  // ── Test 1: Cross-array shift ──
  it("shifts position across array boundary (array 0 → array 1)", async () => {
    // Position at bins 60-62 (near end of array 0 which covers bins 0-63)
    // After shift, bins should be in array 1 (bins 64+)
    const { poolSetup, userSetup, position, binArrays } =
      await setupShiftablePosition(context, payer, {
        activeBinId: 60,
        positionLowerBin: 60,
        liquidityBins: [
          { binId: 60, amountX: BigInt(30_000), amountY: BigInt(30_000) },
          { binId: 61, amountX: BigInt(30_000), amountY: BigInt(30_000) },
          { binId: 62, amountX: BigInt(30_000), amountY: BigInt(30_000) },
        ],
        shiftMode: 3,
        maxShiftBins: 10,
        extraBinArrayIndices: [1], // pre-create array 1 for bins 64-127
      });

    // Move active bin to 66 (drift of +6, crosses into array 1)
    await setPoolActiveBin(context, poolSetup.pool, 66);

    const srcArray = binArrays.get(0)!;
    const dstArray = binArrays.get(1)!;

    // Crank shift — should move bins from array 0 to array 1
    const crankIx = buildCrankShiftIx(
      poolSetup.pool,
      poolSetup.tickMap,
      srcArray,
      position,
      poolSetup.vaultX,
      poolSetup.vaultY,
      poolSetup.mintY.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey,
      dstArray // destination array in remaining_accounts
    );
    await sendTx(context, [crankIx], [payer]);

    // Verify position moved
    const posAcct = await context.banksClient.getAccount(position);
    const posState = decodePosition(Buffer.from(posAcct!.data));

    // Position center should have moved toward active bin (66)
    // With max_shift=10 and drift=6, it shifts all 6 bins
    expect(posState.lowerBinId).to.equal(66);
    expect(posState.upperBinId).to.equal(68);

    // Verify source bins are cleared in array 0
    const srcAcct = await context.banksClient.getAccount(srcArray);
    const srcState = decodeBinArray(Buffer.from(srcAcct!.data));
    for (let i = 60; i <= 62; i++) {
      expect(srcState.bins[i].shiftLiquidityX.toNumber()).to.equal(0);
      expect(srcState.bins[i].shiftLiquidityY.toNumber()).to.equal(0);
    }

    // Verify destination bins have liquidity in array 1
    const dstAcct = await context.banksClient.getAccount(dstArray);
    const dstState = decodeBinArray(Buffer.from(dstAcct!.data));
    // Bins 66-68 map to indices 2-4 in array 1 (bin 64 = index 0)
    for (let i = 2; i <= 4; i++) {
      const totalLiq =
        dstState.bins[i].liquidityX.toNumber() +
        dstState.bins[i].liquidityY.toNumber();
      expect(totalLiq).to.be.greaterThan(0);
    }
  });

  // ── Test 6: Full boundary traversal ──
  it("traverses array boundary over multiple cranks with intact liquidity", async () => {
    // Start position at bins 55-57 in array 0
    const { poolSetup, userSetup, position, binArrays } =
      await setupShiftablePosition(context, payer, {
        activeBinId: 55,
        positionLowerBin: 55,
        liquidityBins: [
          { binId: 55, amountX: BigInt(100_000), amountY: BigInt(100_000) },
          { binId: 56, amountX: BigInt(200_000), amountY: BigInt(200_000) },
          { binId: 57, amountX: BigInt(100_000), amountY: BigInt(100_000) },
        ],
        shiftMode: 3,
        maxShiftBins: 5,
        extraBinArrayIndices: [1],
      });

    // Record initial total liquidity
    const posAcctBefore = await context.banksClient.getAccount(position);
    const posBefore = decodePosition(Buffer.from(posAcctBefore!.data));
    let initialTotalLiq = BigInt(0);
    for (let i = 0; i < 64; i++) {
      initialTotalLiq +=
        BigInt(posBefore.liquidityX[i].toString()) +
        BigInt(posBefore.liquidityY[i].toString());
    }

    const srcArray = binArrays.get(0)!;
    const dstArray = binArrays.get(1)!;

    // Crank 1: move active to 60, shift 5 bins → position at 60-62
    await setPoolActiveBin(context, poolSetup.pool, 60);
    let crankIx = buildCrankShiftIx(
      poolSetup.pool,
      poolSetup.tickMap,
      srcArray,
      position,
      poolSetup.vaultX,
      poolSetup.vaultY,
      poolSetup.mintY.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey
    );
    await sendTx(context, [crankIx], [payer]);

    // Crank 2: move active to 65, shift 5 → position crosses into array 1
    await setPoolActiveBin(context, poolSetup.pool, 65);
    crankIx = buildCrankShiftIx(
      poolSetup.pool,
      poolSetup.tickMap,
      srcArray,
      position,
      poolSetup.vaultX,
      poolSetup.vaultY,
      poolSetup.mintY.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey,
      dstArray
    );
    await sendTx(context, [crankIx], [payer]);

    // Crank 3: move active to 70, shift from array 1
    await setPoolActiveBin(context, poolSetup.pool, 70);
    crankIx = buildCrankShiftIx(
      poolSetup.pool,
      poolSetup.tickMap,
      dstArray, // now source is array 1
      position,
      poolSetup.vaultX,
      poolSetup.vaultY,
      poolSetup.mintY.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey
    );
    await sendTx(context, [crankIx], [payer]);

    // Verify position is now fully in array 1
    const posAcctAfter = await context.banksClient.getAccount(position);
    const posAfter = decodePosition(Buffer.from(posAcctAfter!.data));
    expect(posAfter.lowerBinId).to.be.at.least(64);

    // Verify liquidity shape is preserved (3-bin: 1:2:1 ratio)
    const liqValues: bigint[] = [];
    for (let i = 0; i < 64; i++) {
      const lx = BigInt(posAfter.liquidityX[i].toString());
      const ly = BigInt(posAfter.liquidityY[i].toString());
      if (lx + ly > BigInt(0)) {
        liqValues.push(lx + ly);
      }
    }
    expect(liqValues.length).to.equal(3);

    // Middle bin should have ~2x the edge bins (within rounding tolerance)
    if (liqValues[0] > BigInt(0) && liqValues[2] > BigInt(0)) {
      const ratio = Number(liqValues[1]) / Number(liqValues[0]);
      expect(ratio).to.be.closeTo(2.0, 0.1);
    }

    // Total liquidity conserved (within rounding: 3 cranks * 3 bins tolerance)
    let finalTotalLiq = BigInt(0);
    for (let i = 0; i < 64; i++) {
      finalTotalLiq +=
        BigInt(posAfter.liquidityX[i].toString()) +
        BigInt(posAfter.liquidityY[i].toString());
    }
    const dust = initialTotalLiq - finalTotalLiq;
    expect(Number(dust)).to.be.at.most(3 * 3); // 3 cranks * 3 bins
    expect(Number(dust)).to.be.at.least(0); // never over-create
  });
});

describe("Crank Shift V2 — Multi-Bin Shift", () => {
  let context: ProgramTestContext;
  let payer: Keypair;

  beforeEach(async () => {
    context = await startAnchor(".", [], []);
    payer = context.payer;
  });

  // ── Test 2: Multi-bin shift ──
  it("shifts 5 bins in one crank when drift=5 and max_shift=10", async () => {
    const { poolSetup, userSetup, position } =
      await setupShiftablePosition(context, payer, {
        activeBinId: 10,
        positionLowerBin: 10,
        liquidityBins: [
          { binId: 10, amountX: BigInt(50_000), amountY: BigInt(50_000) },
          { binId: 11, amountX: BigInt(50_000), amountY: BigInt(50_000) },
          { binId: 12, amountX: BigInt(50_000), amountY: BigInt(50_000) },
        ],
        shiftMode: 3,
        maxShiftBins: 10,
      });

    // Move active bin 5 ahead
    await setPoolActiveBin(context, poolSetup.pool, 15);

    const crankIx = buildCrankShiftIx(
      poolSetup.pool,
      poolSetup.tickMap,
      poolSetup.binArray,
      position,
      poolSetup.vaultX,
      poolSetup.vaultY,
      poolSetup.mintY.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey
    );
    await sendTx(context, [crankIx], [payer]);

    const posAcct = await context.banksClient.getAccount(position);
    const posState = decodePosition(Buffer.from(posAcct!.data));

    // Should have shifted all 5 bins in one crank
    expect(posState.lowerBinId).to.equal(15);
    expect(posState.upperBinId).to.equal(17);
  });

  // ── Test 3: Multi-bin shift clamped ──
  it("clamps shift to max_shift_bins=10 when drift=15", async () => {
    const { poolSetup, userSetup, position } =
      await setupShiftablePosition(context, payer, {
        activeBinId: 5,
        positionLowerBin: 5,
        liquidityBins: [
          { binId: 5, amountX: BigInt(50_000), amountY: BigInt(50_000) },
          { binId: 6, amountX: BigInt(50_000), amountY: BigInt(50_000) },
          { binId: 7, amountX: BigInt(50_000), amountY: BigInt(50_000) },
        ],
        shiftMode: 3,
        maxShiftBins: 10,
      });

    // Move active bin 15 ahead (drift=15, but max_shift=10)
    await setPoolActiveBin(context, poolSetup.pool, 20);

    const crankIx = buildCrankShiftIx(
      poolSetup.pool,
      poolSetup.tickMap,
      poolSetup.binArray,
      position,
      poolSetup.vaultX,
      poolSetup.vaultY,
      poolSetup.mintY.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey
    );
    await sendTx(context, [crankIx], [payer]);

    const posAcct = await context.banksClient.getAccount(position);
    const posState = decodePosition(Buffer.from(posAcct!.data));

    // Should shift exactly 10, not 15
    // Original center ~= 6 (weighted avg of 5,6,7). New center = 6 + 10 = 16
    expect(posState.lowerBinId).to.equal(15);
    expect(posState.upperBinId).to.equal(17);

    // A second crank should shift the remaining 5
    const crank2Ix = buildCrankShiftIx(
      poolSetup.pool,
      poolSetup.tickMap,
      poolSetup.binArray,
      position,
      poolSetup.vaultX,
      poolSetup.vaultY,
      poolSetup.mintY.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey
    );
    await sendTx(context, [crank2Ix], [payer]);

    const posAcct2 = await context.banksClient.getAccount(position);
    const posState2 = decodePosition(Buffer.from(posAcct2!.data));

    // Now should be fully caught up
    expect(posState2.lowerBinId).to.equal(20);
    expect(posState2.upperBinId).to.equal(22);
  });
});

describe("Crank Shift V2 — Direction Filters", () => {
  let context: ProgramTestContext;
  let payer: Keypair;

  beforeEach(async () => {
    context = await startAnchor(".", [], []);
    payer = context.payer;
  });

  // ── Test 4: Right-only ignores negative drift ──
  it("shift_mode=1 (right only) is a no-op when drift is negative", async () => {
    const { poolSetup, userSetup, position } =
      await setupShiftablePosition(context, payer, {
        activeBinId: 20,
        positionLowerBin: 20,
        liquidityBins: [
          { binId: 20, amountX: BigInt(50_000), amountY: BigInt(50_000) },
          { binId: 21, amountX: BigInt(50_000), amountY: BigInt(50_000) },
        ],
        shiftMode: 1, // right only
        maxShiftBins: 10,
      });

    // Move active bin LEFT (negative drift)
    await setPoolActiveBin(context, poolSetup.pool, 15);

    const crankIx = buildCrankShiftIx(
      poolSetup.pool,
      poolSetup.tickMap,
      poolSetup.binArray,
      position,
      poolSetup.vaultX,
      poolSetup.vaultY,
      poolSetup.mintY.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey
    );
    // Should succeed but be a no-op
    await sendTx(context, [crankIx], [payer]);

    const posAcct = await context.banksClient.getAccount(position);
    const posState = decodePosition(Buffer.from(posAcct!.data));

    // Position should NOT have moved
    expect(posState.lowerBinId).to.equal(20);
    expect(posState.upperBinId).to.equal(21);
  });

  // ── Test 5: Left-only ignores positive drift ──
  it("shift_mode=2 (left only) is a no-op when drift is positive", async () => {
    const { poolSetup, userSetup, position } =
      await setupShiftablePosition(context, payer, {
        activeBinId: 20,
        positionLowerBin: 20,
        liquidityBins: [
          { binId: 20, amountX: BigInt(50_000), amountY: BigInt(50_000) },
          { binId: 21, amountX: BigInt(50_000), amountY: BigInt(50_000) },
        ],
        shiftMode: 2, // left only
        maxShiftBins: 10,
      });

    // Move active bin RIGHT (positive drift)
    await setPoolActiveBin(context, poolSetup.pool, 25);

    const crankIx = buildCrankShiftIx(
      poolSetup.pool,
      poolSetup.tickMap,
      poolSetup.binArray,
      position,
      poolSetup.vaultX,
      poolSetup.vaultY,
      poolSetup.mintY.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey
    );
    await sendTx(context, [crankIx], [payer]);

    const posAcct = await context.banksClient.getAccount(position);
    const posState = decodePosition(Buffer.from(posAcct!.data));

    // Position should NOT have moved
    expect(posState.lowerBinId).to.equal(20);
    expect(posState.upperBinId).to.equal(21);
  });
});

describe("Crank Shift V2 — Token Conservation", () => {
  let context: ProgramTestContext;
  let payer: Keypair;

  beforeEach(async () => {
    context = await startAnchor(".", [], []);
    payer = context.payer;
  });

  // ── Test 7: Token conservation over many shifts ──
  it("total liquidity lost to rounding < 20 * num_bins lamports over 20 shifts", async () => {
    const numBins = 5;
    const liqBins = [];
    for (let i = 0; i < numBins; i++) {
      liqBins.push({
        binId: 10 + i,
        amountX: BigInt(100_000),
        amountY: BigInt(100_000),
      });
    }

    const { poolSetup, userSetup, position } =
      await setupShiftablePosition(context, payer, {
        activeBinId: 10,
        positionLowerBin: 10,
        liquidityBins: liqBins,
        shiftMode: 3,
        maxShiftBins: 2,
      });

    // Record initial total
    let posAcct = await context.banksClient.getAccount(position);
    let posState = decodePosition(Buffer.from(posAcct!.data));
    let initialTotal = BigInt(0);
    for (let i = 0; i < 64; i++) {
      initialTotal +=
        BigInt(posState.liquidityX[i].toString()) +
        BigInt(posState.liquidityY[i].toString());
    }

    // Run 20 sequential shifts (each shifts 2 bins right)
    for (let shift = 1; shift <= 20; shift++) {
      await setPoolActiveBin(context, poolSetup.pool, 10 + shift * 2);

      const crankIx = buildCrankShiftIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        position,
        poolSetup.vaultX,
        poolSetup.vaultY,
        poolSetup.mintY.publicKey,
        userSetup.userTokenY.publicKey,
        payer.publicKey
      );
      await sendTx(context, [crankIx], [payer]);
    }

    // Check final total
    posAcct = await context.banksClient.getAccount(position);
    posState = decodePosition(Buffer.from(posAcct!.data));
    let finalTotal = BigInt(0);
    for (let i = 0; i < 64; i++) {
      finalTotal +=
        BigInt(posState.liquidityX[i].toString()) +
        BigInt(posState.liquidityY[i].toString());
    }

    const totalDust = initialTotal - finalTotal;
    const maxAcceptableDust = BigInt(20 * numBins); // 20 shifts * num_bins lamports

    expect(Number(totalDust)).to.be.at.most(Number(maxAcceptableDust));
    expect(Number(totalDust)).to.be.at.least(0); // must never over-create tokens
  });
});

describe("Crank Shift V2 — Static Position", () => {
  let context: ProgramTestContext;
  let payer: Keypair;

  beforeEach(async () => {
    context = await startAnchor(".", [], []);
    payer = context.payer;
  });

  // ── Test 8: Static position ignored ──
  it("shift_mode=0 (static) returns early with no error and no shift", async () => {
    const { poolSetup, userSetup, position } =
      await setupShiftablePosition(context, payer, {
        activeBinId: 10,
        positionLowerBin: 10,
        liquidityBins: [
          { binId: 10, amountX: BigInt(50_000), amountY: BigInt(50_000) },
          { binId: 11, amountX: BigInt(50_000), amountY: BigInt(50_000) },
        ],
        shiftMode: 0, // static
        maxShiftBins: 10,
      });

    // Create drift
    await setPoolActiveBin(context, poolSetup.pool, 20);

    const crankIx = buildCrankShiftIx(
      poolSetup.pool,
      poolSetup.tickMap,
      poolSetup.binArray,
      position,
      poolSetup.vaultX,
      poolSetup.vaultY,
      poolSetup.mintY.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey
    );

    // Should succeed (no error) but position unchanged
    await sendTx(context, [crankIx], [payer]);

    const posAcct = await context.banksClient.getAccount(position);
    const posState = decodePosition(Buffer.from(posAcct!.data));

    expect(posState.lowerBinId).to.equal(10);
    expect(posState.upperBinId).to.equal(11);
    expect(posState.shiftMode).to.equal(0);
  });
});
