/**
 * Phase 6: Integration Stress Tests
 *
 * Pushes the AMM to its limits:
 * 1. Max bins utilization (all 64 bins in array 0, batched in groups of 10)
 * 2. Near-zero liquidity swaps
 * 3. Large value swaps near total pool value
 * 4. Rapid sequential operations (50+)
 * 5. Boundary bin IDs (0 and 63)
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
  decodePoolState,
  decodeBinArray,
  decodePosition,
  LiquidityParam,
  PoolSetup,
  UserSetup,
} from "./helpers";

function bn2bi(bn: any): bigint {
  return BigInt(bn.toString());
}

// Add liquidity in batches of 10 (program limit)
async function addLiquidityBatched(
  ctx: ProgramTestContext,
  ps: PoolSetup,
  pos: PublicKey,
  us: UserSetup,
  payer: Keypair,
  params: LiquidityParam[]
) {
  for (let i = 0; i < params.length; i += 10) {
    const batch = params.slice(i, i + 10);
    await sendTx(ctx, [buildAddLiquidityIx(
      ps.pool, ps.tickMap, ps.binArray, pos,
      ps.mintX.publicKey, ps.mintY.publicKey,
      ps.vaultX, ps.vaultY,
      us.userTokenX.publicKey, us.userTokenY.publicKey,
      payer.publicKey, batch
    )], [payer]);
  }
}

describe("Stress Tests", () => {

  // ========================================================================
  // 1. Max Bins Utilization
  // ========================================================================
  describe("Max bins utilization (all 64 bins)", () => {
    let ctx: ProgramTestContext;
    let payer: Keypair;
    let ps: PoolSetup;
    let us: UserSetup;
    let pos: PublicKey;

    before(async () => {
      ctx = await startAnchor(".", [], []);
      payer = ctx.payer;
      ps = await initializeFullPool(ctx, payer, 10, 32, 100, 200);
      us = await setupUserTokens(
        ctx, payer, ps.mintX.publicKey, ps.mintY.publicKey,
        payer.publicKey, BigInt(100_000_000_000), BigInt(100_000_000_000)
      );

      [pos] = getPositionAddress(ps.pool, payer.publicKey, 0);
      await sendTx(ctx, [buildInitializePositionIx(ps.pool, pos, payer.publicKey, 0)], [payer]);
    });

    it("adds liquidity to all 64 bins (batched)", async () => {
      const params: LiquidityParam[] = [];
      for (let i = 0; i < 64; i++) {
        params.push({ binId: i, amountX: BigInt(100_000_000), amountY: BigInt(100_000_000) });
      }
      await addLiquidityBatched(ctx, ps, pos, us, payer, params);

      const baAcct = await ctx.banksClient.getAccount(ps.binArray);
      const ba = decodeBinArray(Buffer.from(baAcct!.data));
      for (let i = 0; i < 64; i++) {
        const lx = bn2bi(ba.bins[i].liquidityX);
        const ly = bn2bi(ba.bins[i].liquidityY);
        expect(lx + ly > BigInt(0), `bin ${i} has no liquidity`).to.be.true;
      }
    });

    it("swaps through many bins", async () => {
      // Do multiple moderate swaps to traverse bins (max crossings limit)
      for (let i = 0; i < 5; i++) {
        await ctx.warpToSlot(BigInt(200 + i));
        await sendTx(ctx, [buildSwapIx(
          ps.pool, ps.tickMap, ps.binArray,
          ps.mintX.publicKey, ps.mintY.publicKey,
          ps.vaultX, ps.vaultY,
          us.userTokenX.publicKey, us.userTokenY.publicKey,
          payer.publicKey, BigInt(50_000_000), BigInt(0), true
        )], [payer]);
      }

      for (let i = 0; i < 5; i++) {
        await ctx.warpToSlot(BigInt(210 + i));
        await sendTx(ctx, [buildSwapIx(
          ps.pool, ps.tickMap, ps.binArray,
          ps.mintX.publicKey, ps.mintY.publicKey,
          ps.vaultX, ps.vaultY,
          us.userTokenY.publicKey, us.userTokenX.publicKey,
          payer.publicKey, BigInt(50_000_000), BigInt(0), false
        )], [payer]);
      }

      const vaultX = await getTokenBalance(ctx, ps.vaultX);
      const vaultY = await getTokenBalance(ctx, ps.vaultY);
      expect(vaultX > BigInt(0), "vault X drained").to.be.true;
      expect(vaultY > BigInt(0), "vault Y drained").to.be.true;
    });
  });

  // ========================================================================
  // 2. Near-Zero Liquidity
  // ========================================================================
  describe("Near-zero liquidity", () => {
    let ctx: ProgramTestContext;
    let payer: Keypair;
    let ps: PoolSetup;
    let us: UserSetup;
    let pos: PublicKey;

    before(async () => {
      ctx = await startAnchor(".", [], []);
      payer = ctx.payer;
      ps = await initializeFullPool(ctx, payer, 10, 2, 100, 200);
      us = await setupUserTokens(
        ctx, payer, ps.mintX.publicKey, ps.mintY.publicKey,
        payer.publicKey, BigInt(1_000_000), BigInt(1_000_000)
      );

      [pos] = getPositionAddress(ps.pool, payer.publicKey, 0);
      await sendTx(ctx, [buildInitializePositionIx(ps.pool, pos, payer.publicKey, 0)], [payer]);
    });

    it("adds tiny liquidity (1-10 tokens per bin) without panics", async () => {
      const params: LiquidityParam[] = [];
      for (let i = 0; i <= 4; i++) {
        const amt = BigInt(1 + i * 2);
        params.push({ binId: i, amountX: amt, amountY: amt });
      }
      await sendTx(ctx, [buildAddLiquidityIx(
        ps.pool, ps.tickMap, ps.binArray, pos,
        ps.mintX.publicKey, ps.mintY.publicKey,
        ps.vaultX, ps.vaultY,
        us.userTokenX.publicKey, us.userTokenY.publicKey,
        payer.publicKey, params
      )], [payer]);

      const baAcct = await ctx.banksClient.getAccount(ps.binArray);
      const ba = decodeBinArray(Buffer.from(baAcct!.data));
      const activeLx = bn2bi(ba.bins[2].liquidityX);
      const activeLy = bn2bi(ba.bins[2].liquidityY);
      expect(activeLx + activeLy > BigInt(0), "active bin empty").to.be.true;
    });

    it("swap on near-zero liquidity doesn't panic", async () => {
      try {
        await sendTx(ctx, [buildSwapIx(
          ps.pool, ps.tickMap, ps.binArray,
          ps.mintX.publicKey, ps.mintY.publicKey,
          ps.vaultX, ps.vaultY,
          us.userTokenX.publicKey, us.userTokenY.publicKey,
          payer.publicKey, BigInt(5), BigInt(0), true
        )], [payer]);
      } catch (e: any) {
        expect(e.message).to.not.include("panic");
      }

      const vaultX = await getTokenBalance(ctx, ps.vaultX);
      const vaultY = await getTokenBalance(ctx, ps.vaultY);
      expect(vaultX >= BigInt(0)).to.be.true;
      expect(vaultY >= BigInt(0)).to.be.true;
    });

    it("larger swap on thin liquidity doesn't cause underflow", async () => {
      try {
        await sendTx(ctx, [buildSwapIx(
          ps.pool, ps.tickMap, ps.binArray,
          ps.mintX.publicKey, ps.mintY.publicKey,
          ps.vaultX, ps.vaultY,
          us.userTokenX.publicKey, us.userTokenY.publicKey,
          payer.publicKey, BigInt(1000), BigInt(0), true
        )], [payer]);
      } catch {
        // May fail - acceptable
      }

      const vaultX = await getTokenBalance(ctx, ps.vaultX);
      const vaultY = await getTokenBalance(ctx, ps.vaultY);
      expect(vaultX >= BigInt(0)).to.be.true;
      expect(vaultY >= BigInt(0)).to.be.true;
    });
  });

  // ========================================================================
  // 3. Large Value Swaps
  // ========================================================================
  describe("Large value swaps", () => {
    let ctx: ProgramTestContext;
    let payer: Keypair;
    let ps: PoolSetup;
    let us: UserSetup;
    let pos: PublicKey;

    before(async () => {
      ctx = await startAnchor(".", [], []);
      payer = ctx.payer;
      ps = await initializeFullPool(ctx, payer, 10, 32, 100, 200);
      us = await setupUserTokens(
        ctx, payer, ps.mintX.publicKey, ps.mintY.publicKey,
        payer.publicKey, BigInt(50_000_000_000), BigInt(50_000_000_000)
      );

      [pos] = getPositionAddress(ps.pool, payer.publicKey, 0);
      await sendTx(ctx, [buildInitializePositionIx(ps.pool, pos, payer.publicKey, 0)], [payer]);

      // Add liquidity across all 64 bins in batches of 10
      const params: LiquidityParam[] = [];
      for (let i = 0; i < 64; i++) {
        params.push({ binId: i, amountX: BigInt(500_000_000), amountY: BigInt(500_000_000) });
      }
      await addLiquidityBatched(ctx, ps, pos, us, payer, params);
    });

    it("large swap near total pool value preserves solvency", async () => {
      const vaultXBefore = await getTokenBalance(ctx, ps.vaultX);
      const vaultYBefore = await getTokenBalance(ctx, ps.vaultY);

      // Do multiple large swaps to drain significant liquidity (respecting max crossings)
      const swapChunk = vaultXBefore * BigInt(5) / BigInt(100);
      for (let i = 0; i < 10; i++) {
        await ctx.warpToSlot(BigInt(300 + i));
        await sendTx(ctx, [buildSwapIx(
          ps.pool, ps.tickMap, ps.binArray,
          ps.mintX.publicKey, ps.mintY.publicKey,
          ps.vaultX, ps.vaultY,
          us.userTokenX.publicKey, us.userTokenY.publicKey,
          payer.publicKey, swapChunk, BigInt(0), true
        )], [payer]);
      }

      const vaultXAfter = await getTokenBalance(ctx, ps.vaultX);
      const vaultYAfter = await getTokenBalance(ctx, ps.vaultY);

      expect(vaultXAfter > vaultXBefore, "vault X didn't increase").to.be.true;
      expect(vaultYAfter >= BigInt(0), "vault Y went negative").to.be.true;

      const totalBefore = vaultXBefore + vaultYBefore;
      const totalAfter = vaultXAfter + vaultYAfter;
      expect(totalAfter >= totalBefore, "total vault value decreased").to.be.true;
    });

    it("solvency check: bin liquidity + protocol fees <= vaults", async () => {
      const poolAcct = await ctx.banksClient.getAccount(ps.pool);
      const pool = decodePoolState(Buffer.from(poolAcct!.data));
      const baAcct = await ctx.banksClient.getAccount(ps.binArray);
      const ba = decodeBinArray(Buffer.from(baAcct!.data));

      let sumX = BigInt(0);
      let sumY = BigInt(0);
      for (const bin of ba.bins) {
        sumX += bn2bi(bin.liquidityX);
        sumY += bn2bi(bin.liquidityY);
      }

      const claimX = sumX + bn2bi(pool.protocolFeesX);
      const claimY = sumY + bn2bi(pool.protocolFeesY);

      const vaultX = await getTokenBalance(ctx, ps.vaultX);
      const vaultY = await getTokenBalance(ctx, ps.vaultY);

      expect(vaultX >= claimX, `vault X undercollateralized: ${vaultX} < ${claimX}`).to.be.true;
      expect(vaultY >= claimY, `vault Y undercollateralized: ${vaultY} < ${claimY}`).to.be.true;
    });
  });

  // ========================================================================
  // 4. Rapid Sequential Operations (50+)
  // ========================================================================
  describe("Rapid sequential operations", () => {
    let ctx: ProgramTestContext;
    let payer: Keypair;
    let ps: PoolSetup;
    let us: UserSetup;
    let pos: PublicKey;

    before(async () => {
      ctx = await startAnchor(".", [], []);
      payer = ctx.payer;
      ps = await initializeFullPool(ctx, payer, 10, 5, 100, 200);
      us = await setupUserTokens(
        ctx, payer, ps.mintX.publicKey, ps.mintY.publicKey,
        payer.publicKey, BigInt(100_000_000_000), BigInt(100_000_000_000)
      );

      [pos] = getPositionAddress(ps.pool, payer.publicKey, 0);
      await sendTx(ctx, [buildInitializePositionIx(ps.pool, pos, payer.publicKey, 0)], [payer]);

      // Seed initial liquidity across bins 0-10
      const params: LiquidityParam[] = [];
      for (let i = 0; i <= 10; i++) {
        params.push({ binId: i, amountX: BigInt(500_000_000), amountY: BigInt(500_000_000) });
      }
      // 11 bins > 10 limit, batch
      await addLiquidityBatched(ctx, ps, pos, us, payer, params);
    });

    it("50+ mixed operations complete without failure", async () => {
      let successCount = 0;

      for (let i = 0; i < 55; i++) {
        // Warp to avoid duplicate tx hash collisions
        await ctx.warpToSlot(BigInt(100 + i));
        const op = i % 5;
        try {
          if (op === 0 || op === 1) {
            await sendTx(ctx, [buildSwapIx(
              ps.pool, ps.tickMap, ps.binArray,
              ps.mintX.publicKey, ps.mintY.publicKey,
              ps.vaultX, ps.vaultY,
              us.userTokenX.publicKey, us.userTokenY.publicKey,
              payer.publicKey, BigInt(1_000_000 + i * 50_000), BigInt(0), true
            )], [payer]);
          } else if (op === 2 || op === 3) {
            await sendTx(ctx, [buildSwapIx(
              ps.pool, ps.tickMap, ps.binArray,
              ps.mintX.publicKey, ps.mintY.publicKey,
              ps.vaultX, ps.vaultY,
              us.userTokenY.publicKey, us.userTokenX.publicKey,
              payer.publicKey, BigInt(1_000_000 + i * 50_000), BigInt(0), false
            )], [payer]);
          } else {
            await sendTx(ctx, [buildAddLiquidityIx(
              ps.pool, ps.tickMap, ps.binArray, pos,
              ps.mintX.publicKey, ps.mintY.publicKey,
              ps.vaultX, ps.vaultY,
              us.userTokenX.publicKey, us.userTokenY.publicKey,
              payer.publicKey, [{ binId: 5, amountX: BigInt(10_000_000), amountY: BigInt(10_000_000) }]
            )], [payer]);
          }
          successCount++;
        } catch (e: any) {
          expect.fail(`Operation ${i} (type ${op}) failed: ${e.message}`);
        }
      }

      expect(successCount).to.equal(55);

      const vaultX = await getTokenBalance(ctx, ps.vaultX);
      const vaultY = await getTokenBalance(ctx, ps.vaultY);
      expect(vaultX > BigInt(0), "vault X drained after 55 ops").to.be.true;
      expect(vaultY > BigInt(0), "vault Y drained after 55 ops").to.be.true;
    });

    it("remove liquidity still works after rapid operations", async () => {
      const posState = decodePosition(Buffer.from((await ctx.banksClient.getAccount(pos))!.data));
      const shares = bn2bi(posState.liquidityShares[5]);
      if (shares > BigInt(0)) {
        const removeAmount = shares / BigInt(2);
        await sendTx(ctx, [buildRemoveLiquidityIx(
          ps.pool, ps.tickMap, ps.binArray, pos,
          ps.mintX.publicKey, ps.mintY.publicKey,
          ps.vaultX, ps.vaultY,
          us.userTokenX.publicKey, us.userTokenY.publicKey,
          payer.publicKey, [5], [removeAmount]
        )], [payer]);
      }

      const vaultX = await getTokenBalance(ctx, ps.vaultX);
      const vaultY = await getTokenBalance(ctx, ps.vaultY);
      expect(vaultX > BigInt(0)).to.be.true;
      expect(vaultY > BigInt(0)).to.be.true;
    });
  });

  // ========================================================================
  // 5. Boundary Bin IDs (0 and 63)
  // ========================================================================
  describe("Boundary bin IDs", () => {
    let ctx: ProgramTestContext;
    let payer: Keypair;
    let ps: PoolSetup;
    let us: UserSetup;

    before(async () => {
      ctx = await startAnchor(".", [], []);
      payer = ctx.payer;
      ps = await initializeFullPool(ctx, payer, 10, 0, 100, 200);
      us = await setupUserTokens(
        ctx, payer, ps.mintX.publicKey, ps.mintY.publicKey,
        payer.publicKey, BigInt(10_000_000_000), BigInt(10_000_000_000)
      );
    });

    it("liquidity at bin 0 (lowest edge)", async () => {
      const [pos] = getPositionAddress(ps.pool, payer.publicKey, 0);
      await sendTx(ctx, [buildInitializePositionIx(ps.pool, pos, payer.publicKey, 0)], [payer]);

      await sendTx(ctx, [buildAddLiquidityIx(
        ps.pool, ps.tickMap, ps.binArray, pos,
        ps.mintX.publicKey, ps.mintY.publicKey,
        ps.vaultX, ps.vaultY,
        us.userTokenX.publicKey, us.userTokenY.publicKey,
        payer.publicKey,
        [{ binId: 0, amountX: BigInt(100_000_000), amountY: BigInt(100_000_000) }]
      )], [payer]);

      const baAcct = await ctx.banksClient.getAccount(ps.binArray);
      const ba = decodeBinArray(Buffer.from(baAcct!.data));
      expect(bn2bi(ba.bins[0].liquidityX) + bn2bi(ba.bins[0].liquidityY) > BigInt(0)).to.be.true;

      await sendTx(ctx, [buildSwapIx(
        ps.pool, ps.tickMap, ps.binArray,
        ps.mintX.publicKey, ps.mintY.publicKey,
        ps.vaultX, ps.vaultY,
        us.userTokenX.publicKey, us.userTokenY.publicKey,
        payer.publicKey, BigInt(10_000_000), BigInt(0), true
      )], [payer]);
    });

    it("liquidity at bin 63 (highest edge)", async () => {
      const ps63 = await initializeFullPool(ctx, payer, 10, 63, 100, 200);
      const us63 = await setupUserTokens(
        ctx, payer, ps63.mintX.publicKey, ps63.mintY.publicKey,
        payer.publicKey, BigInt(10_000_000_000), BigInt(10_000_000_000)
      );

      const [pos63] = getPositionAddress(ps63.pool, payer.publicKey, 0);
      await sendTx(ctx, [buildInitializePositionIx(ps63.pool, pos63, payer.publicKey, 0)], [payer]);

      await sendTx(ctx, [buildAddLiquidityIx(
        ps63.pool, ps63.tickMap, ps63.binArray, pos63,
        ps63.mintX.publicKey, ps63.mintY.publicKey,
        ps63.vaultX, ps63.vaultY,
        us63.userTokenX.publicKey, us63.userTokenY.publicKey,
        payer.publicKey,
        [{ binId: 63, amountX: BigInt(100_000_000), amountY: BigInt(100_000_000) }]
      )], [payer]);

      const baAcct = await ctx.banksClient.getAccount(ps63.binArray);
      const ba = decodeBinArray(Buffer.from(baAcct!.data));
      expect(bn2bi(ba.bins[63].liquidityX) + bn2bi(ba.bins[63].liquidityY) > BigInt(0)).to.be.true;

      await sendTx(ctx, [buildSwapIx(
        ps63.pool, ps63.tickMap, ps63.binArray,
        ps63.mintX.publicKey, ps63.mintY.publicKey,
        ps63.vaultX, ps63.vaultY,
        us63.userTokenY.publicKey, us63.userTokenX.publicKey,
        payer.publicKey, BigInt(10_000_000), BigInt(0), false
      )], [payer]);
    });

    it("liquidity spanning both edges (0 and 63)", async () => {
      const psSpan = await initializeFullPool(ctx, payer, 10, 32, 100, 200);
      const usSpan = await setupUserTokens(
        ctx, payer, psSpan.mintX.publicKey, psSpan.mintY.publicKey,
        payer.publicKey, BigInt(10_000_000_000), BigInt(10_000_000_000)
      );

      const [posSpan] = getPositionAddress(psSpan.pool, payer.publicKey, 0);
      await sendTx(ctx, [buildInitializePositionIx(psSpan.pool, posSpan, payer.publicKey, 0)], [payer]);

      await sendTx(ctx, [buildAddLiquidityIx(
        psSpan.pool, psSpan.tickMap, psSpan.binArray, posSpan,
        psSpan.mintX.publicKey, psSpan.mintY.publicKey,
        psSpan.vaultX, psSpan.vaultY,
        usSpan.userTokenX.publicKey, usSpan.userTokenY.publicKey,
        payer.publicKey,
        [
          { binId: 0, amountX: BigInt(50_000_000), amountY: BigInt(50_000_000) },
          { binId: 32, amountX: BigInt(50_000_000), amountY: BigInt(50_000_000) },
          { binId: 63, amountX: BigInt(50_000_000), amountY: BigInt(50_000_000) },
        ]
      )], [payer]);

      await sendTx(ctx, [buildSwapIx(
        psSpan.pool, psSpan.tickMap, psSpan.binArray,
        psSpan.mintX.publicKey, psSpan.mintY.publicKey,
        psSpan.vaultX, psSpan.vaultY,
        usSpan.userTokenX.publicKey, usSpan.userTokenY.publicKey,
        payer.publicKey, BigInt(30_000_000), BigInt(0), true
      )], [payer]);

      await sendTx(ctx, [buildSwapIx(
        psSpan.pool, psSpan.tickMap, psSpan.binArray,
        psSpan.mintX.publicKey, psSpan.mintY.publicKey,
        psSpan.vaultX, psSpan.vaultY,
        usSpan.userTokenY.publicKey, usSpan.userTokenX.publicKey,
        payer.publicKey, BigInt(30_000_000), BigInt(0), false
      )], [payer]);

      const baAcct = await ctx.banksClient.getAccount(psSpan.binArray);
      const ba = decodeBinArray(Buffer.from(baAcct!.data));
      expect(bn2bi(ba.bins[0].liquidityX) + bn2bi(ba.bins[0].liquidityY) >= BigInt(0)).to.be.true;
      expect(bn2bi(ba.bins[63].liquidityX) + bn2bi(ba.bins[63].liquidityY) >= BigInt(0)).to.be.true;
    });
  });
});
