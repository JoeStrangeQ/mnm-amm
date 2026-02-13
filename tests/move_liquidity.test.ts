import { startAnchor, ProgramTestContext } from "solana-bankrun";
import { Keypair } from "@solana/web3.js";
import { expect } from "chai";

import {
  initializeFullPool,
  setupUserTokens,
  sendTx,
  buildAddLiquidityIx,
  buildInitializePositionIx,
  buildMoveLiquidityIx,
  getPositionAddress,
  decodeBinArray,
  decodeTickMap,
  decodePosition,
  isBitmapBitSet,
  PoolSetup,
  UserSetup,
} from "./helpers";

describe("MnM AMM - Move Liquidity", () => {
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
      BigInt(10_000_000),
      BigInt(10_000_000)
    );
  });

  it("moves liquidity between bins within same array", async () => {
    const srcBinId = 5;
    const dstBinId = 10;
    const amountX = BigInt(1000);
    const amountY = BigInt(2000);

    // Add liquidity to source bin
    const [position] = getPositionAddress(
      poolSetup.pool,
      payer.publicKey,
      srcBinId
    );

    // Initialize position before adding liquidity
    const initPosIx = buildInitializePositionIx(
      poolSetup.pool,
      position,
      payer.publicKey,
      srcBinId
    );
    await sendTx(context, [initPosIx], [payer]);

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
      [{ binId: srcBinId, amountX, amountY }]
    );
    await sendTx(context, [addIx], [payer]);

    // Verify source bin has liquidity
    let binArrayAcct = await context.banksClient.getAccount(
      poolSetup.binArray
    );
    let binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
    expect(binArrayState.bins[srcBinId].liquidityX.toNumber()).to.equal(
      Number(amountX)
    );
    expect(binArrayState.bins[srcBinId].liquidityY.toNumber()).to.equal(
      Number(amountY)
    );

    // Move all liquidity from src to dst
    // amount = total_bin_liquidity = amountX + amountY
    const totalLiq = amountX + amountY;

    const moveIx = buildMoveLiquidityIx(
      poolSetup.pool,
      poolSetup.tickMap,
      poolSetup.binArray,
      position,
      payer.publicKey,
      [srcBinId],
      [dstBinId],
      [totalLiq]
    );
    await sendTx(context, [moveIx], [payer]);

    // Verify source bin empty
    binArrayAcct = await context.banksClient.getAccount(poolSetup.binArray);
    binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
    expect(binArrayState.bins[srcBinId].liquidityX.toNumber()).to.equal(0);
    expect(binArrayState.bins[srcBinId].liquidityY.toNumber()).to.equal(0);

    // Verify dest bin has liquidity
    expect(binArrayState.bins[dstBinId].liquidityX.toNumber()).to.equal(
      Number(amountX)
    );
    expect(binArrayState.bins[dstBinId].liquidityY.toNumber()).to.equal(
      Number(amountY)
    );

    // Verify bitmap updated
    const tmAcct = await context.banksClient.getAccount(poolSetup.tickMap);
    const tmState = decodeTickMap(Buffer.from(tmAcct!.data));
    expect(isBitmapBitSet(tmState.bitmap, srcBinId % 896)).to.be.false;
    expect(isBitmapBitSet(tmState.bitmap, dstBinId % 896)).to.be.true;
  });

  it("position bounds expand on move to higher bin", async () => {
    const srcBinId = 5;
    const dstBinId = 20;
    const amountX = BigInt(500);
    const amountY = BigInt(500);

    const [position] = getPositionAddress(
      poolSetup.pool,
      payer.publicKey,
      srcBinId
    );

    // Initialize position before adding liquidity
    const initPosIx = buildInitializePositionIx(
      poolSetup.pool,
      position,
      payer.publicKey,
      srcBinId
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
      [{ binId: srcBinId, amountX, amountY }]
    );
    await sendTx(context, [addIx], [payer]);

    // Verify initial position bounds
    let posAcct = await context.banksClient.getAccount(position);
    let posState = decodePosition(Buffer.from(posAcct!.data));
    expect(posState.lowerBinId).to.equal(srcBinId);
    expect(posState.upperBinId).to.equal(srcBinId);

    // Move to higher bin
    const totalLiq = amountX + amountY;
    const moveIx = buildMoveLiquidityIx(
      poolSetup.pool,
      poolSetup.tickMap,
      poolSetup.binArray,
      position,
      payer.publicKey,
      [srcBinId],
      [dstBinId],
      [totalLiq]
    );
    await sendTx(context, [moveIx], [payer]);

    // Verify position bounds expanded
    posAcct = await context.banksClient.getAccount(position);
    posState = decodePosition(Buffer.from(posAcct!.data));
    // lower_bin_id stays as original (5), upper expands to 20
    expect(posState.lowerBinId).to.equal(srcBinId);
    expect(posState.upperBinId).to.equal(dstBinId);
  });

  it("moves partial liquidity", async () => {
    const srcBinId = 3;
    const dstBinId = 7;
    const amountX = BigInt(1000);
    const amountY = BigInt(1000);

    const [position] = getPositionAddress(
      poolSetup.pool,
      payer.publicKey,
      srcBinId
    );

    // Initialize position before adding liquidity
    const initPosIx = buildInitializePositionIx(
      poolSetup.pool,
      position,
      payer.publicKey,
      srcBinId
    );
    await sendTx(context, [initPosIx], [payer]);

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
      [{ binId: srcBinId, amountX, amountY }]
    );
    await sendTx(context, [addIx], [payer]);

    // Move 50% of liquidity
    const totalLiq = amountX + amountY;
    const moveAmount = totalLiq / BigInt(2);

    const moveIx = buildMoveLiquidityIx(
      poolSetup.pool,
      poolSetup.tickMap,
      poolSetup.binArray,
      position,
      payer.publicKey,
      [srcBinId],
      [dstBinId],
      [moveAmount]
    );
    await sendTx(context, [moveIx], [payer]);

    // Verify source still has liquidity
    const binArrayAcct = await context.banksClient.getAccount(
      poolSetup.binArray
    );
    const binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
    expect(binArrayState.bins[srcBinId].liquidityX.toNumber()).to.equal(500);
    expect(binArrayState.bins[srcBinId].liquidityY.toNumber()).to.equal(500);

    // Verify dest has liquidity
    expect(binArrayState.bins[dstBinId].liquidityX.toNumber()).to.equal(500);
    expect(binArrayState.bins[dstBinId].liquidityY.toNumber()).to.equal(500);

    // Source bit should still be set (has remaining liquidity)
    const tmAcct = await context.banksClient.getAccount(poolSetup.tickMap);
    const tmState = decodeTickMap(Buffer.from(tmAcct!.data));
    expect(isBitmapBitSet(tmState.bitmap, srcBinId % 896)).to.be.true;
    expect(isBitmapBitSet(tmState.bitmap, dstBinId % 896)).to.be.true;
  });
});
