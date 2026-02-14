/**
 * Phase 4: Property-Based Testing
 *
 * Verifies mathematical properties with randomized inputs:
 * 1. Swap output monotonicity
 * 2. Add/remove liquidity conservation
 * 3. Price monotonicity across bins
 * 4. Fee symmetry
 * 5. Commutativity of small swaps (splitting penalty)
 */
import { startAnchor, ProgramTestContext } from "solana-bankrun";
import { Keypair, PublicKey } from "@solana/web3.js";
import { expect } from "chai";

import {
  initializeFullPool,
  setupUserTokens,
  sendTx,
  buildAddLiquidityIx,
  buildRemoveLiquidityIx,
  buildSwapIx,
  buildInitializePositionIx,
  getPositionAddress,
  getTokenBalance,
  decodePosition,
  decodePoolState,
  LiquidityParam,
  PoolSetup,
  UserSetup,
} from "./helpers";

// ============================================================================
// Deterministic PRNG (xorshift32)
// ============================================================================
class PRNG {
  private state: number;
  constructor(seed: number) {
    this.state = seed || 1;
  }
  next(): number {
    let x = this.state;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state;
  }
  /** Random bigint in [min, max] */
  randBigInt(min: bigint, max: bigint): bigint {
    const range = max - min + BigInt(1);
    const r = BigInt(this.next()) % range;
    return min + (r < BigInt(0) ? -r : r);
  }
  /** Random int in [min, max] */
  randInt(min: number, max: number): number {
    return min + (this.next() % (max - min + 1));
  }
}

// ============================================================================
// 1. Swap Output Monotonicity
// ============================================================================
describe("Property: Swap Output Monotonicity", () => {
  let ctx: ProgramTestContext;
  let payer: Keypair;
  let ps: PoolSetup;

  before(async () => {
    ctx = await startAnchor(".", [], []);
    payer = ctx.payer;
    ps = await initializeFullPool(ctx, payer, 10, 0, 100, 200);

    // Deep liquidity
    const lp = await setupUserTokens(ctx, payer, ps.mintX.publicKey, ps.mintY.publicKey, payer.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000));
    const [lpPos] = getPositionAddress(ps.pool, payer.publicKey, 0);
    await sendTx(ctx, [buildInitializePositionIx(ps.pool, lpPos, payer.publicKey, 0)], [payer]);
    const params: LiquidityParam[] = [];
    for (let i = 0; i <= 4; i++) {
      params.push({ binId: i, amountX: BigInt(5_000_000_000), amountY: BigInt(5_000_000_000) });
    }
    await sendTx(ctx, [buildAddLiquidityIx(ps.pool, ps.tickMap, ps.binArray, lpPos, ps.mintX.publicKey, ps.mintY.publicKey, ps.vaultX, ps.vaultY, lp.userTokenX.publicKey, lp.userTokenY.publicKey, payer.publicKey, params)], [payer]);
  });

  it("larger X→Y input yields larger output (10 iterations)", async () => {
    const rng = new PRNG(42);
    // Generate sorted random amounts
    const amounts: bigint[] = [];
    for (let i = 0; i < 10; i++) {
      amounts.push(rng.randBigInt(BigInt(100_000), BigInt(10_000_000)));
    }
    amounts.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    const outputs: bigint[] = [];
    for (const amt of amounts) {
      // Fresh state per swap - create new user tokens each time
      const freshCtx = await startAnchor(".", [], []);
      const freshPayer = freshCtx.payer;
      const freshPs = await initializeFullPool(freshCtx, freshPayer, 10, 0, 100, 200);

      const lp = await setupUserTokens(freshCtx, freshPayer, freshPs.mintX.publicKey, freshPs.mintY.publicKey, freshPayer.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000));
      const [lpPos] = getPositionAddress(freshPs.pool, freshPayer.publicKey, 0);
      await sendTx(freshCtx, [buildInitializePositionIx(freshPs.pool, lpPos, freshPayer.publicKey, 0)], [freshPayer]);
      const params: LiquidityParam[] = [];
      for (let i = 0; i <= 4; i++) {
        params.push({ binId: i, amountX: BigInt(5_000_000_000), amountY: BigInt(5_000_000_000) });
      }
      await sendTx(freshCtx, [buildAddLiquidityIx(freshPs.pool, freshPs.tickMap, freshPs.binArray, lpPos, freshPs.mintX.publicKey, freshPs.mintY.publicKey, freshPs.vaultX, freshPs.vaultY, lp.userTokenX.publicKey, lp.userTokenY.publicKey, freshPayer.publicKey, params)], [freshPayer]);

      const user = await setupUserTokens(freshCtx, freshPayer, freshPs.mintX.publicKey, freshPs.mintY.publicKey, freshPayer.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000));
      const yBefore = await getTokenBalance(freshCtx, user.userTokenY.publicKey);
      await sendTx(freshCtx, [buildSwapIx(freshPs.pool, freshPs.tickMap, freshPs.binArray, freshPs.mintX.publicKey, freshPs.mintY.publicKey, freshPs.vaultX, freshPs.vaultY, user.userTokenX.publicKey, user.userTokenY.publicKey, freshPayer.publicKey, amt, BigInt(0), true)], [freshPayer]);
      const yAfter = await getTokenBalance(freshCtx, user.userTokenY.publicKey);
      outputs.push(yAfter - yBefore);
    }

    for (let i = 1; i < outputs.length; i++) {
      expect(
        outputs[i] >= outputs[i - 1],
        `Monotonicity violated: input ${amounts[i - 1]}→${outputs[i - 1]}, input ${amounts[i]}→${outputs[i]}`
      ).to.be.true;
    }
  });
});

// ============================================================================
// 2. Add/Remove Liquidity Conservation
// ============================================================================
describe("Property: Add/Remove Liquidity Conservation", () => {
  it("removing all shares returns ≤ deposited amount (10 iterations)", async () => {
    const rng = new PRNG(123);

    for (let iter = 0; iter < 10; iter++) {
      const ctx = await startAnchor(".", [], []);
      const payer = ctx.payer;
      const ps = await initializeFullPool(ctx, payer, 10, 0, 100, 200);

      const amountX = rng.randBigInt(BigInt(1_000_000), BigInt(500_000_000));
      const amountY = rng.randBigInt(BigInt(1_000_000), BigInt(500_000_000));
      const binId = rng.randInt(0, 4);

      const user = await setupUserTokens(ctx, payer, ps.mintX.publicKey, ps.mintY.publicKey, payer.publicKey, BigInt(10_000_000_000), BigInt(10_000_000_000));

      const xBefore = await getTokenBalance(ctx, user.userTokenX.publicKey);
      const yBefore = await getTokenBalance(ctx, user.userTokenY.publicKey);

      // Add liquidity
      const [pos] = getPositionAddress(ps.pool, payer.publicKey, binId);
      await sendTx(ctx, [buildInitializePositionIx(ps.pool, pos, payer.publicKey, binId)], [payer]);
      await sendTx(ctx, [buildAddLiquidityIx(ps.pool, ps.tickMap, ps.binArray, pos, ps.mintX.publicKey, ps.mintY.publicKey, ps.vaultX, ps.vaultY, user.userTokenX.publicKey, user.userTokenY.publicKey, payer.publicKey, [{ binId, amountX, amountY }])], [payer]);

      // Read shares
      const posState = decodePosition(Buffer.from((await ctx.banksClient.getAccount(pos))!.data));
      const idx = binId - posState.lowerBinId;
      const shares = BigInt(posState.liquidityShares[idx].toString());

      // Remove all
      if (shares > BigInt(0)) {
        await sendTx(ctx, [buildRemoveLiquidityIx(ps.pool, ps.tickMap, ps.binArray, pos, ps.mintX.publicKey, ps.mintY.publicKey, ps.vaultX, ps.vaultY, user.userTokenX.publicKey, user.userTokenY.publicKey, payer.publicKey, [binId], [shares])], [payer]);
      }

      const xAfter = await getTokenBalance(ctx, user.userTokenX.publicKey);
      const yAfter = await getTokenBalance(ctx, user.userTokenY.publicKey);

      // User should not have more than before
      const totalBefore = xBefore + yBefore;
      const totalAfter = xAfter + yAfter;
      expect(
        totalAfter <= totalBefore,
        `iter ${iter}: Conservation violated! deposited X=${amountX} Y=${amountY}, gained ${totalAfter - totalBefore}`
      ).to.be.true;
    }
  });
});

// ============================================================================
// 3. Price Monotonicity Across Bins
// ============================================================================
describe("Property: Price Monotonicity Across Bins", () => {
  it("higher bin ID yields better X→Y rate (more Y per X)", async () => {
    // For X→Y swaps, higher bin means higher price of X in terms of Y,
    // so swapping at higher active bin should give more Y output.
    // We test by creating pools at different active bins and swapping same amount.
    const rng = new PRNG(777);
    const binIds = [0, 1, 2, 3, 4];

    const outputs: bigint[] = [];
    for (const activeBin of binIds) {
      const ctx = await startAnchor(".", [], []);
      const payer = ctx.payer;
      const ps = await initializeFullPool(ctx, payer, 10, activeBin, 100, 200);

      // Add liquidity only at the active bin
      const user = await setupUserTokens(ctx, payer, ps.mintX.publicKey, ps.mintY.publicKey, payer.publicKey, BigInt(10_000_000_000), BigInt(10_000_000_000));
      const [pos] = getPositionAddress(ps.pool, payer.publicKey, activeBin);
      await sendTx(ctx, [buildInitializePositionIx(ps.pool, pos, payer.publicKey, activeBin)], [payer]);
      await sendTx(ctx, [buildAddLiquidityIx(ps.pool, ps.tickMap, ps.binArray, pos, ps.mintX.publicKey, ps.mintY.publicKey, ps.vaultX, ps.vaultY, user.userTokenX.publicKey, user.userTokenY.publicKey, payer.publicKey, [{ binId: activeBin, amountX: BigInt(1_000_000_000), amountY: BigInt(1_000_000_000) }])], [payer]);

      // Swap X→Y
      const swapper = await setupUserTokens(ctx, payer, ps.mintX.publicKey, ps.mintY.publicKey, payer.publicKey, BigInt(10_000_000_000), BigInt(10_000_000_000));
      const yBefore = await getTokenBalance(ctx, swapper.userTokenY.publicKey);
      const swapAmt = BigInt(1_000_000);
      await sendTx(ctx, [buildSwapIx(ps.pool, ps.tickMap, ps.binArray, ps.mintX.publicKey, ps.mintY.publicKey, ps.vaultX, ps.vaultY, swapper.userTokenX.publicKey, swapper.userTokenY.publicKey, payer.publicKey, swapAmt, BigInt(0), true)], [payer]);
      const yAfter = await getTokenBalance(ctx, swapper.userTokenY.publicKey);
      outputs.push(yAfter - yBefore);
    }

    // Higher bin ID → higher price → more Y output for same X input
    for (let i = 1; i < outputs.length; i++) {
      expect(
        outputs[i] >= outputs[i - 1],
        `Price monotonicity violated: bin ${binIds[i - 1]}→${outputs[i - 1]}Y, bin ${binIds[i]}→${outputs[i]}Y`
      ).to.be.true;
    }
  });
});

// ============================================================================
// 4. Fee Symmetry
// ============================================================================
describe("Property: Fee Symmetry", () => {
  it("X→Y and Y→X swaps charge proportional fees (10 iterations)", async () => {
    const rng = new PRNG(999);

    for (let iter = 0; iter < 10; iter++) {
      const swapAmt = rng.randBigInt(BigInt(1_000_000), BigInt(50_000_000));

      // X→Y swap
      const ctx1 = await startAnchor(".", [], []);
      const payer1 = ctx1.payer;
      const ps1 = await initializeFullPool(ctx1, payer1, 10, 0, 100, 200);
      const lp1 = await setupUserTokens(ctx1, payer1, ps1.mintX.publicKey, ps1.mintY.publicKey, payer1.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000));
      const [lpPos1] = getPositionAddress(ps1.pool, payer1.publicKey, 0);
      await sendTx(ctx1, [buildInitializePositionIx(ps1.pool, lpPos1, payer1.publicKey, 0)], [payer1]);
      await sendTx(ctx1, [buildAddLiquidityIx(ps1.pool, ps1.tickMap, ps1.binArray, lpPos1, ps1.mintX.publicKey, ps1.mintY.publicKey, ps1.vaultX, ps1.vaultY, lp1.userTokenX.publicKey, lp1.userTokenY.publicKey, payer1.publicKey, [{ binId: 0, amountX: BigInt(5_000_000_000), amountY: BigInt(5_000_000_000) }])], [payer1]);

      const user1 = await setupUserTokens(ctx1, payer1, ps1.mintX.publicKey, ps1.mintY.publicKey, payer1.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000));
      const x1Before = await getTokenBalance(ctx1, user1.userTokenX.publicKey);
      const y1Before = await getTokenBalance(ctx1, user1.userTokenY.publicKey);
      await sendTx(ctx1, [buildSwapIx(ps1.pool, ps1.tickMap, ps1.binArray, ps1.mintX.publicKey, ps1.mintY.publicKey, ps1.vaultX, ps1.vaultY, user1.userTokenX.publicKey, user1.userTokenY.publicKey, payer1.publicKey, swapAmt, BigInt(0), true)], [payer1]);
      const x1After = await getTokenBalance(ctx1, user1.userTokenX.publicKey);
      const y1After = await getTokenBalance(ctx1, user1.userTokenY.publicKey);
      const xSpent = x1Before - x1After;
      const yReceived = y1After - y1Before;

      // Y→X swap (same amount)
      const ctx2 = await startAnchor(".", [], []);
      const payer2 = ctx2.payer;
      const ps2 = await initializeFullPool(ctx2, payer2, 10, 0, 100, 200);
      const lp2 = await setupUserTokens(ctx2, payer2, ps2.mintX.publicKey, ps2.mintY.publicKey, payer2.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000));
      const [lpPos2] = getPositionAddress(ps2.pool, payer2.publicKey, 0);
      await sendTx(ctx2, [buildInitializePositionIx(ps2.pool, lpPos2, payer2.publicKey, 0)], [payer2]);
      await sendTx(ctx2, [buildAddLiquidityIx(ps2.pool, ps2.tickMap, ps2.binArray, lpPos2, ps2.mintX.publicKey, ps2.mintY.publicKey, ps2.vaultX, ps2.vaultY, lp2.userTokenX.publicKey, lp2.userTokenY.publicKey, payer2.publicKey, [{ binId: 0, amountX: BigInt(5_000_000_000), amountY: BigInt(5_000_000_000) }])], [payer2]);

      const user2 = await setupUserTokens(ctx2, payer2, ps2.mintX.publicKey, ps2.mintY.publicKey, payer2.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000));
      const y2Before = await getTokenBalance(ctx2, user2.userTokenY.publicKey);
      const x2Before = await getTokenBalance(ctx2, user2.userTokenX.publicKey);
      await sendTx(ctx2, [buildSwapIx(ps2.pool, ps2.tickMap, ps2.binArray, ps2.mintX.publicKey, ps2.mintY.publicKey, ps2.vaultX, ps2.vaultY, user2.userTokenY.publicKey, user2.userTokenX.publicKey, payer2.publicKey, swapAmt, BigInt(0), false)], [payer2]);
      const y2After = await getTokenBalance(ctx2, user2.userTokenY.publicKey);
      const x2After = await getTokenBalance(ctx2, user2.userTokenX.publicKey);
      const ySpent = y2Before - y2After;
      const xReceived = x2After - x2Before;

      // At bin 0 (price = 1.0 in Q64), fees should be symmetric:
      // fee_rate is the same for both directions, so the fee as a fraction of input should be the same.
      // Check: (input - output) / input should be similar for both directions
      // Since price at bin 0 is 1:1, xSpent ≈ yReceived + fees, and ySpent ≈ xReceived + fees
      // Fee fraction: (xSpent - yReceived) / xSpent vs (ySpent - xReceived) / ySpent
      const feeX = xSpent - yReceived;
      const feeY = ySpent - xReceived;

      // Both fees should be positive (can't profit from a single swap)
      expect(feeX >= BigInt(0), `iter ${iter}: X→Y swap has negative fee`).to.be.true;
      expect(feeY >= BigInt(0), `iter ${iter}: Y→X swap has negative fee`).to.be.true;

      // Fee ratios should be close (within 1% of each other relative to input)
      // fee/input should be ~ protocolFee + lpFee = 300 bps = 3%
      // Allow tolerance for rounding
      if (xSpent > BigInt(0) && ySpent > BigInt(0)) {
        const feeRatioX = Number(feeX * BigInt(10000)) / Number(xSpent);
        const feeRatioY = Number(feeY * BigInt(10000)) / Number(ySpent);
        const diff = Math.abs(feeRatioX - feeRatioY);
        expect(diff < 100, `iter ${iter}: Fee asymmetry too large: X rate=${feeRatioX.toFixed(1)}bps, Y rate=${feeRatioY.toFixed(1)}bps`).to.be.true;
      }
    }
  });
});

// ============================================================================
// 5. Splitting Penalty (Commutativity of Small Swaps)
// ============================================================================
describe("Property: Splitting Penalty", () => {
  it("N small swaps yield ≤ one large swap (10 iterations)", async () => {
    const rng = new PRNG(555);

    for (let iter = 0; iter < 10; iter++) {
      const totalAmt = rng.randBigInt(BigInt(1_000_000), BigInt(20_000_000));
      const numPieces = rng.randInt(2, 5);
      const pieceAmt = totalAmt / BigInt(numPieces);
      if (pieceAmt === BigInt(0)) continue;

      // Single large swap
      const ctx1 = await startAnchor(".", [], []);
      const payer1 = ctx1.payer;
      const ps1 = await initializeFullPool(ctx1, payer1, 10, 0, 100, 200);
      const lp1 = await setupUserTokens(ctx1, payer1, ps1.mintX.publicKey, ps1.mintY.publicKey, payer1.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000));
      const [lpPos1] = getPositionAddress(ps1.pool, payer1.publicKey, 0);
      await sendTx(ctx1, [buildInitializePositionIx(ps1.pool, lpPos1, payer1.publicKey, 0)], [payer1]);
      const params1: LiquidityParam[] = [];
      for (let i = 0; i <= 4; i++) {
        params1.push({ binId: i, amountX: BigInt(5_000_000_000), amountY: BigInt(5_000_000_000) });
      }
      await sendTx(ctx1, [buildAddLiquidityIx(ps1.pool, ps1.tickMap, ps1.binArray, lpPos1, ps1.mintX.publicKey, ps1.mintY.publicKey, ps1.vaultX, ps1.vaultY, lp1.userTokenX.publicKey, lp1.userTokenY.publicKey, payer1.publicKey, params1)], [payer1]);

      const singleUser = await setupUserTokens(ctx1, payer1, ps1.mintX.publicKey, ps1.mintY.publicKey, payer1.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000));
      // Use exact amount = pieceAmt * numPieces (may differ from totalAmt due to integer division)
      const exactTotal = pieceAmt * BigInt(numPieces);
      const yBefore1 = await getTokenBalance(ctx1, singleUser.userTokenY.publicKey);
      await sendTx(ctx1, [buildSwapIx(ps1.pool, ps1.tickMap, ps1.binArray, ps1.mintX.publicKey, ps1.mintY.publicKey, ps1.vaultX, ps1.vaultY, singleUser.userTokenX.publicKey, singleUser.userTokenY.publicKey, payer1.publicKey, exactTotal, BigInt(0), true)], [payer1]);
      const yAfter1 = await getTokenBalance(ctx1, singleUser.userTokenY.publicKey);
      const singleOutput = yAfter1 - yBefore1;

      // Split into N small swaps
      const ctx2 = await startAnchor(".", [], []);
      const payer2 = ctx2.payer;
      const ps2 = await initializeFullPool(ctx2, payer2, 10, 0, 100, 200);
      const lp2 = await setupUserTokens(ctx2, payer2, ps2.mintX.publicKey, ps2.mintY.publicKey, payer2.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000));
      const [lpPos2] = getPositionAddress(ps2.pool, payer2.publicKey, 0);
      await sendTx(ctx2, [buildInitializePositionIx(ps2.pool, lpPos2, payer2.publicKey, 0)], [payer2]);
      const params2: LiquidityParam[] = [];
      for (let i = 0; i <= 4; i++) {
        params2.push({ binId: i, amountX: BigInt(5_000_000_000), amountY: BigInt(5_000_000_000) });
      }
      await sendTx(ctx2, [buildAddLiquidityIx(ps2.pool, ps2.tickMap, ps2.binArray, lpPos2, ps2.mintX.publicKey, ps2.mintY.publicKey, ps2.vaultX, ps2.vaultY, lp2.userTokenX.publicKey, lp2.userTokenY.publicKey, payer2.publicKey, params2)], [payer2]);

      const splitUser = await setupUserTokens(ctx2, payer2, ps2.mintX.publicKey, ps2.mintY.publicKey, payer2.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000));
      const yBefore2 = await getTokenBalance(ctx2, splitUser.userTokenY.publicKey);
      for (let p = 0; p < numPieces; p++) {
        // Warp slot forward to avoid duplicate tx hash
        await ctx2.warpToSlot(BigInt(100 + p * 10));
        await sendTx(ctx2, [buildSwapIx(ps2.pool, ps2.tickMap, ps2.binArray, ps2.mintX.publicKey, ps2.mintY.publicKey, ps2.vaultX, ps2.vaultY, splitUser.userTokenX.publicKey, splitUser.userTokenY.publicKey, payer2.publicKey, pieceAmt, BigInt(0), true)], [payer2]);
      }
      const yAfter2 = await getTokenBalance(ctx2, splitUser.userTokenY.publicKey);
      const splitOutput = yAfter2 - yBefore2;

      // Allow small rounding tolerance: split may exceed single by up to numPieces tokens
      // due to integer rounding in each sub-swap
      const tolerance = BigInt(numPieces);
      expect(
        splitOutput <= singleOutput + tolerance,
        `iter ${iter}: Split ${numPieces}x${pieceAmt} got ${splitOutput} > single ${exactTotal} got ${singleOutput} (tolerance ${tolerance})`
      ).to.be.true;
    }
  });
});
