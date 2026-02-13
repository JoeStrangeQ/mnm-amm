import { startAnchor, ProgramTestContext } from "solana-bankrun";
import { Keypair } from "@solana/web3.js";
import { expect } from "chai";
import BN from "bn.js";

import {
  initializeFullPool,
  setupUserTokens,
  sendTx,
  sendTxExpectFail,
  buildAddLiquidityIx,
  buildInitializePositionIx,
  buildSwapIx,
  getPositionAddress,
  decodePoolState,
  decodeBinArray,
  getTokenBalance,
  PoolSetup,
  UserSetup,
} from "./helpers";

describe("MnM AMM - Swap", () => {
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
      BigInt(10_000_000),
      BigInt(10_000_000)
    );
  });

  describe("swap X to Y", () => {
    it("swaps X to Y in active bin", async () => {
      // Deposit Y into bin 0 so we can swap X for Y
      const binId = 0;
      const depositY = BigInt(100_000);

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
        [{ binId, amountX: BigInt(0), amountY: depositY }]
      );
      await sendTx(context, [addIx], [payer]);

      // Record balances before swap
      const userXBefore = await getTokenBalance(
        context,
        userSetup.userTokenX.publicKey
      );
      const userYBefore = await getTokenBalance(
        context,
        userSetup.userTokenY.publicKey
      );

      // Swap 100 X to Y
      const swapAmount = BigInt(100);
      const swapIx = buildSwapIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenX.publicKey, // user_token_in (X)
        userSetup.userTokenY.publicKey, // user_token_out (Y)
        payer.publicKey,
        swapAmount,
        BigInt(0), // min_amount_out
        true // swap_x_to_y
      );
      await sendTx(context, [swapIx], [payer]);

      // Verify user received Y tokens
      const userXAfter = await getTokenBalance(
        context,
        userSetup.userTokenX.publicKey
      );
      const userYAfter = await getTokenBalance(
        context,
        userSetup.userTokenY.publicKey
      );

      // User should have spent some X
      expect(userXAfter < userXBefore).to.be.true;
      // User should have received some Y
      expect(userYAfter > userYBefore).to.be.true;

      // At bin_id=0 with bin_step=10, price = 1.0 (Q64_ONE)
      // After 40bps total fee (10+30), amount_after_fee = 100 - 0 = ~99.6
      // At price 1.0, output Y should be approximately equal to input X minus fees
      const yReceived = userYAfter - userYBefore;
      expect(yReceived > BigInt(0)).to.be.true;

      // Verify pool active_bin_id unchanged (not exhausted)
      const poolAcct = await context.banksClient.getAccount(poolSetup.pool);
      const poolState = decodePoolState(Buffer.from(poolAcct!.data));
      expect(poolState.activeBinId).to.equal(0);
    });
  });

  describe("swap Y to X", () => {
    it("swaps Y to X in active bin", async () => {
      // Deposit X into bin 0
      const binId = 0;
      const depositX = BigInt(100_000);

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
        [{ binId, amountX: depositX, amountY: BigInt(0) }]
      );
      await sendTx(context, [addIx], [payer]);

      // Record balances
      const userXBefore = await getTokenBalance(
        context,
        userSetup.userTokenX.publicKey
      );
      const userYBefore = await getTokenBalance(
        context,
        userSetup.userTokenY.publicKey
      );

      // Swap 100 Y to X
      const swapAmount = BigInt(100);
      const swapIx = buildSwapIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenY.publicKey, // user_token_in (Y)
        userSetup.userTokenX.publicKey, // user_token_out (X)
        payer.publicKey,
        swapAmount,
        BigInt(0),
        false // swap_y_to_x
      );
      await sendTx(context, [swapIx], [payer]);

      const userXAfter = await getTokenBalance(
        context,
        userSetup.userTokenX.publicKey
      );
      const userYAfter = await getTokenBalance(
        context,
        userSetup.userTokenY.publicKey
      );

      // User spent Y, received X
      expect(userYAfter < userYBefore).to.be.true;
      expect(userXAfter > userXBefore).to.be.true;

      const xReceived = userXAfter - userXBefore;
      expect(xReceived > BigInt(0)).to.be.true;
    });
  });

  describe("slippage protection", () => {
    it("respects slippage protection", async () => {
      // Deposit Y into bin 0
      const binId = 0;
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
        [{ binId, amountX: BigInt(0), amountY: BigInt(10_000) }]
      );
      await sendTx(context, [addIx], [payer]);

      // Swap with absurdly high min_amount_out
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
        BigInt(999_999_999), // Impossible min_amount_out
        true
      );

      const result = await sendTxExpectFail(context, [swapIx], [payer]);
      expect(result).to.not.be.null;
    });
  });

  describe("fee collection", () => {
    it("collects fees on swap", async () => {
      // Deposit Y into bin 0
      const binId = 0;
      const depositY = BigInt(1_000_000);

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
        [{ binId, amountX: BigInt(0), amountY: depositY }]
      );
      await sendTx(context, [addIx], [payer]);

      // Do a substantial swap to generate fees
      const swapAmount = BigInt(100_000);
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
        swapAmount,
        BigInt(0),
        true
      );
      await sendTx(context, [swapIx], [payer]);

      // Verify fee accumulators updated
      const poolAcct = await context.banksClient.getAccount(poolSetup.pool);
      const poolState = decodePoolState(Buffer.from(poolAcct!.data));

      // With 10bps protocol fee on a 100K swap, protocol_fees_x should be > 0
      // Total fee = 40bps = 0.4% of consumed amount
      // Protocol fee = 10bps portion
      expect(poolState.protocolFeesX.toNumber()).to.be.greaterThan(0);

      // fee_growth_global_x should also be updated (LP fees)
      expect(poolState.feeGrowthGlobalX.gt(new BN(0))).to.be.true;
    });
  });

  describe("bin crossing", () => {
    it("handles bin crossing during swap", async () => {
      // For y_to_x swap: direction = !swap_x_to_y = true, searches right (increasing bin IDs)
      // Put X in bin 0 (small) and X in bin 1 (more)
      const binId0 = 0;
      const binId1 = 1;

      // Position covers both bins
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

      // Add small X to bin 0, more X to bin 1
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
          { binId: binId0, amountX: BigInt(100), amountY: BigInt(0) },
          { binId: binId1, amountX: BigInt(100_000), amountY: BigInt(0) },
        ]
      );
      await sendTx(context, [addIx], [payer]);

      // Swap enough Y to exhaust bin 0's X and cross to bin 1
      // At price 1.0, ~100 Y would buy ~100 X (minus fees), exhausting bin 0
      // Then cross to bin 1 where more X is available
      const swapAmount = BigInt(500);
      const swapIx = buildSwapIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenY.publicKey, // user_token_in (Y)
        userSetup.userTokenX.publicKey, // user_token_out (X)
        payer.publicKey,
        swapAmount,
        BigInt(0),
        false // y_to_x
      );
      await sendTx(context, [swapIx], [payer]);

      // Verify active_bin_id updated (should have moved to bin 1)
      const poolAcct = await context.banksClient.getAccount(poolSetup.pool);
      const poolState = decodePoolState(Buffer.from(poolAcct!.data));
      expect(poolState.activeBinId).to.equal(1);

      // Verify bin 0 X is exhausted
      const binArrayAcct = await context.banksClient.getAccount(
        poolSetup.binArray
      );
      const binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      expect(binArrayState.bins[0].liquidityX.toNumber()).to.equal(0);

      // Verify user received X
      const userXAfter = await getTokenBalance(
        context,
        userSetup.userTokenX.publicKey
      );
      // User started with 10M, spent 100 on deposit to bin0, 100K on deposit to bin1
      // Then received some X back from swap
      const baseline = BigInt(10_000_000) - BigInt(100) - BigInt(100_000);
      expect(userXAfter > baseline).to.be.true;
    });
  });
});
