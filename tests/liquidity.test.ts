import { startAnchor, ProgramTestContext } from "solana-bankrun";
import { Keypair } from "@solana/web3.js";
import { expect } from "chai";

import {
  initializeFullPool,
  setupUserTokens,
  sendTx,
  buildAddLiquidityIx,
  buildRemoveLiquidityIx,
  buildInitializePositionIx,
  getPositionAddress,
  decodePoolState,
  decodeBinArray,
  decodeTickMap,
  decodePosition,
  getTokenBalance,
  isBitmapBitSet,
  isActiveBinSet,
  LiquidityParam,
  PoolSetup,
  UserSetup,
} from "./helpers";

describe("MnM AMM - Liquidity", () => {
  let context: ProgramTestContext;
  let payer: Keypair;
  let poolSetup: PoolSetup;
  let userSetup: UserSetup;

  beforeEach(async () => {
    context = await startAnchor(".", [], []);
    payer = context.payer;
    poolSetup = await initializeFullPool(context, payer);
    userSetup = await setupUserTokens(
      context,
      payer,
      poolSetup.mintX.publicKey,
      poolSetup.mintY.publicKey,
      payer.publicKey,
      BigInt(1_000_000_000),
      BigInt(1_000_000_000)
    );
  });

  describe("add_liquidity", () => {
    it("adds liquidity to a single bin", async () => {
      const binId = 0;
      const amountX = BigInt(1000);
      const amountY = BigInt(1000);

      const [position] = getPositionAddress(
        poolSetup.pool,
        payer.publicKey,
        binId
      );

      // Initialize position before adding liquidity
      const initPosIx = buildInitializePositionIx(
        poolSetup.pool,
        position,
        payer.publicKey,
        binId
      );
      await sendTx(context, [initPosIx], [payer]);

      const params: LiquidityParam[] = [
        { binId, amountX, amountY },
      ];

      const ix = buildAddLiquidityIx(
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
        params
      );

      await sendTx(context, [ix], [payer]);

      // Verify bin liquidity updated
      const binArrayAcct = await context.banksClient.getAccount(
        poolSetup.binArray
      );
      const binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      expect(binArrayState.bins[binId].liquidityX.toNumber()).to.equal(
        Number(amountX)
      );
      expect(binArrayState.bins[binId].liquidityY.toNumber()).to.equal(
        Number(amountY)
      );

      // Verify position created
      const posAcct = await context.banksClient.getAccount(position);
      expect(posAcct).to.not.be.null;
      const posState = decodePosition(Buffer.from(posAcct!.data));
      expect(posState.owner.toBase58()).to.equal(payer.publicKey.toBase58());
      expect(posState.pool.toBase58()).to.equal(poolSetup.pool.toBase58());
      expect(posState.lowerBinId).to.equal(binId);
      expect(posState.upperBinId).to.equal(binId);

      // Shares = amountX + amountY
      const expectedShares = Number(amountX) + Number(amountY);
      expect(posState.liquidityShares[0].toNumber()).to.equal(expectedShares);

      // Verify tick_map bit is set
      const tmAcct = await context.banksClient.getAccount(poolSetup.tickMap);
      const tmState = decodeTickMap(Buffer.from(tmAcct!.data));
      const bitIndex = binId % 896;
      expect(isBitmapBitSet(tmState.bitmap, bitIndex)).to.be.true;

      // Verify active_bins bit is set (H-03 fix)
      expect(isActiveBinSet(binArrayState.activeBins, binId)).to.be.true;

      // Verify tokens transferred to vault
      const vaultXBalance = await getTokenBalance(context, poolSetup.vaultX);
      const vaultYBalance = await getTokenBalance(context, poolSetup.vaultY);
      expect(vaultXBalance).to.equal(amountX);
      expect(vaultYBalance).to.equal(amountY);

      // Verify pool totals
      const poolAcct = await context.banksClient.getAccount(poolSetup.pool);
      const poolState = decodePoolState(Buffer.from(poolAcct!.data));
      expect(poolState.totalLiquidityX.toNumber()).to.equal(Number(amountX));
      expect(poolState.totalLiquidityY.toNumber()).to.equal(Number(amountY));
    });

    it("adds liquidity to multiple bins", async () => {
      const binId0 = 0;
      const binId1 = 1;
      const binId2 = 2;
      const amount = BigInt(500);

      const [position] = getPositionAddress(
        poolSetup.pool,
        payer.publicKey,
        binId0
      );

      // Initialize position before adding liquidity
      const initPosIx = buildInitializePositionIx(
        poolSetup.pool,
        position,
        payer.publicKey,
        binId0
      );
      await sendTx(context, [initPosIx], [payer]);

      const params: LiquidityParam[] = [
        { binId: binId0, amountX: amount, amountY: amount },
        { binId: binId1, amountX: amount, amountY: amount },
        { binId: binId2, amountX: amount, amountY: amount },
      ];

      const ix = buildAddLiquidityIx(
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
        params
      );

      await sendTx(context, [ix], [payer]);

      // Verify all bins have liquidity
      const binArrayAcct = await context.banksClient.getAccount(
        poolSetup.binArray
      );
      const binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      for (const id of [binId0, binId1, binId2]) {
        expect(binArrayState.bins[id].liquidityX.toNumber()).to.equal(
          Number(amount)
        );
        expect(binArrayState.bins[id].liquidityY.toNumber()).to.equal(
          Number(amount)
        );
      }

      // Verify position bounds
      const posAcct = await context.banksClient.getAccount(position);
      const posState = decodePosition(Buffer.from(posAcct!.data));
      expect(posState.lowerBinId).to.equal(binId0);
      expect(posState.upperBinId).to.equal(binId2);

      // Verify all bitmap bits set
      const tmAcct = await context.banksClient.getAccount(poolSetup.tickMap);
      const tmState = decodeTickMap(Buffer.from(tmAcct!.data));
      for (const id of [binId0, binId1, binId2]) {
        expect(isBitmapBitSet(tmState.bitmap, id % 896)).to.be.true;
        // H-03: Verify active_bins bits set
        expect(isActiveBinSet(binArrayState.activeBins, id)).to.be.true;
      }

      // Verify total tokens transferred
      const vaultXBalance = await getTokenBalance(context, poolSetup.vaultX);
      const vaultYBalance = await getTokenBalance(context, poolSetup.vaultY);
      expect(vaultXBalance).to.equal(amount * BigInt(3));
      expect(vaultYBalance).to.equal(amount * BigInt(3));
    });

    it("adds liquidity with only token X", async () => {
      const binId = 5;

      const [position] = getPositionAddress(
        poolSetup.pool,
        payer.publicKey,
        binId
      );

      // Initialize position before adding liquidity
      const initPosIx = buildInitializePositionIx(
        poolSetup.pool,
        position,
        payer.publicKey,
        binId
      );
      await sendTx(context, [initPosIx], [payer]);

      const params: LiquidityParam[] = [
        { binId, amountX: BigInt(2000), amountY: BigInt(0) },
      ];

      const ix = buildAddLiquidityIx(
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
        params
      );

      await sendTx(context, [ix], [payer]);

      const binArrayAcct = await context.banksClient.getAccount(
        poolSetup.binArray
      );
      const binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      expect(binArrayState.bins[binId].liquidityX.toNumber()).to.equal(2000);
      expect(binArrayState.bins[binId].liquidityY.toNumber()).to.equal(0);

      const vaultXBalance = await getTokenBalance(context, poolSetup.vaultX);
      expect(vaultXBalance).to.equal(BigInt(2000));
      const vaultYBalance = await getTokenBalance(context, poolSetup.vaultY);
      expect(vaultYBalance).to.equal(BigInt(0));
    });
  });

  describe("remove_liquidity", () => {
    it("removes liquidity from a bin", async () => {
      // First add liquidity
      const binId = 0;
      const amountX = BigInt(1000);
      const amountY = BigInt(1000);
      const totalLiq = amountX + amountY;

      const [position] = getPositionAddress(
        poolSetup.pool,
        payer.publicKey,
        binId
      );

      // Initialize position before adding liquidity
      const initPosIx = buildInitializePositionIx(
        poolSetup.pool,
        position,
        payer.publicKey,
        binId
      );
      await sendTx(context, [initPosIx], [payer]);

      const addParams: LiquidityParam[] = [
        { binId, amountX, amountY },
      ];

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
        addParams
      );
      await sendTx(context, [addIx], [payer]);

      // Record user balances before removal
      const userXBefore = await getTokenBalance(
        context,
        userSetup.userTokenX.publicKey
      );
      const userYBefore = await getTokenBalance(
        context,
        userSetup.userTokenY.publicKey
      );

      // Remove 50% of shares (total liquidity shares = amountX + amountY = 2000)
      const removeAmount = totalLiq / BigInt(2); // 1000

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
        [removeAmount]
      );
      await sendTx(context, [removeIx], [payer]);

      // Verify proportional withdrawal
      // share_amount / total_bin_liquidity * liquidity_x = 1000/2000 * 1000 = 500
      const userXAfter = await getTokenBalance(
        context,
        userSetup.userTokenX.publicKey
      );
      const userYAfter = await getTokenBalance(
        context,
        userSetup.userTokenY.publicKey
      );

      const xReturned = userXAfter - userXBefore;
      const yReturned = userYAfter - userYBefore;
      expect(xReturned).to.equal(BigInt(500));
      expect(yReturned).to.equal(BigInt(500));

      // Bin should still have remaining liquidity
      const binArrayAcct = await context.banksClient.getAccount(
        poolSetup.binArray
      );
      const binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      expect(binArrayState.bins[binId].liquidityX.toNumber()).to.equal(500);
      expect(binArrayState.bins[binId].liquidityY.toNumber()).to.equal(500);
    });

    it("removes all liquidity and clears bitmap", async () => {
      const binId = 3;
      const amountX = BigInt(500);
      const amountY = BigInt(500);
      const totalLiq = amountX + amountY;

      const [position] = getPositionAddress(
        poolSetup.pool,
        payer.publicKey,
        binId
      );

      // Initialize position before adding liquidity
      const initPosIx = buildInitializePositionIx(
        poolSetup.pool,
        position,
        payer.publicKey,
        binId
      );
      await sendTx(context, [initPosIx], [payer]);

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

      // Verify bit is set
      let tmAcct = await context.banksClient.getAccount(poolSetup.tickMap);
      let tmState = decodeTickMap(Buffer.from(tmAcct!.data));
      expect(isBitmapBitSet(tmState.bitmap, binId % 896)).to.be.true;

      // Remove all liquidity (amount = total bin liquidity = amountX + amountY)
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
        [totalLiq]
      );
      await sendTx(context, [removeIx], [payer]);

      // Verify bin is empty
      const binArrayAcct = await context.banksClient.getAccount(
        poolSetup.binArray
      );
      const binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      expect(binArrayState.bins[binId].liquidityX.toNumber()).to.equal(0);
      expect(binArrayState.bins[binId].liquidityY.toNumber()).to.equal(0);

      // Verify bitmap bit cleared
      tmAcct = await context.banksClient.getAccount(poolSetup.tickMap);
      tmState = decodeTickMap(Buffer.from(tmAcct!.data));
      expect(isBitmapBitSet(tmState.bitmap, binId % 896)).to.be.false;

      // H-03: Verify active_bins bit cleared
      expect(isActiveBinSet(binArrayState.activeBins, binId)).to.be.false;

      // Verify pool totals back to zero
      const poolAcct = await context.banksClient.getAccount(poolSetup.pool);
      const poolState = decodePoolState(Buffer.from(poolAcct!.data));
      expect(poolState.totalLiquidityX.toNumber()).to.equal(0);
      expect(poolState.totalLiquidityY.toNumber()).to.equal(0);
    });
  });
});
