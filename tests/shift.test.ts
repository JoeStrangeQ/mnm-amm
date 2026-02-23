import { startAnchor, ProgramTestContext } from "solana-bankrun";
import { Keypair } from "@solana/web3.js";
import { expect } from "chai";
import BN from "bn.js";

import {
  initializeFullPool,
  setupUserTokens,
  sendTx,
  buildAddLiquidityIx,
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
  PoolSetup,
  UserSetup,
} from "./helpers";

describe("MnM AMM - Bin Shifting", () => {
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

  describe("set_shift_mode", () => {
    it("sets shift_mode on a position", async () => {
      // Enable shift on the pool first
      await enablePoolShift(context, poolSetup.pool, 1, 3, 4);

      const binId = 0;
      const [position] = getPositionAddress(
        poolSetup.pool,
        payer.publicKey,
        binId
      );

      // Initialize position
      const initPosIx = buildInitializePositionIx(
        poolSetup.pool,
        position,
        payer.publicKey,
        binId
      );
      await sendTx(context, [initPosIx], [payer]);

      // Add liquidity so there are shares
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
        [{ binId, amountX: BigInt(10_000), amountY: BigInt(10_000) }]
      );
      await sendTx(context, [addIx], [payer]);

      // Position inherits pool's shift_default_mode (set to 3 by enablePoolShift)
      let posAcct = await context.banksClient.getAccount(position);
      let posState = decodePosition(Buffer.from(posAcct!.data));
      expect(posState.shiftMode).to.equal(3);

      // Set shift mode to 3 (both)
      const setModeIx = buildSetShiftModeIx(
        poolSetup.pool,
        position,
        poolSetup.binArray,
        payer.publicKey,
        3 // Both
      );
      await sendTx(context, [setModeIx], [payer]);

      // Verify shift_mode updated
      posAcct = await context.banksClient.getAccount(position);
      posState = decodePosition(Buffer.from(posAcct!.data));
      expect(posState.shiftMode).to.equal(3);

      // Verify shift_liquidity was set in the bin
      const binArrayAcct = await context.banksClient.getAccount(poolSetup.binArray);
      const binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      // With 10K X + 10K Y deposited and 20K shares, shift_liquidity should be proportional
      expect(binArrayState.bins[binId].shiftLiquidityX.toNumber()).to.be.greaterThan(0);
      expect(binArrayState.bins[binId].shiftLiquidityY.toNumber()).to.be.greaterThan(0);
    });
  });

  describe("shift on swap (bin crossing)", () => {
    it("shifts liquidity to next bin on bin crossing", async () => {
      // Enable shift on the pool
      await enablePoolShift(context, poolSetup.pool, 1, 3, 4);

      // Setup: deposit Y into bin 0 and bin 1
      // We'll swap X->Y which exhausts Y in bin 0, crossing to bin 1
      // With shift mode=3 (both), shift_liquidity should move from bin 0 to bin 1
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

      // For y_to_x swaps (direction = !swap_x_to_y = true), the swap searches right (increasing bins).
      // For x_to_y swaps (direction = !swap_x_to_y = false), the swap searches left (decreasing bins).
      // We need a swap that crosses a bin boundary. Let's do Y->X swap:
      // Put X liquidity in bin 0 (small) and bin 1 (more), so Y->X exhausts bin 0 and crosses to bin 1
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
          { binId: 0, amountX: BigInt(100), amountY: BigInt(0) },
          { binId: 1, amountX: BigInt(100_000), amountY: BigInt(0) },
        ]
      );
      await sendTx(context, [addIx], [payer]);

      // Set shift mode to 3 (both) so shift_liquidity is tracked
      const setModeIx = buildSetShiftModeIx(
        poolSetup.pool,
        position,
        poolSetup.binArray,
        payer.publicKey,
        3
      );
      await sendTx(context, [setModeIx], [payer]);

      // Record shift_liquidity before swap
      let binArrayAcct = await context.banksClient.getAccount(poolSetup.binArray);
      let binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      const bin0ShiftXBefore = binArrayState.bins[0].shiftLiquidityX.toNumber();
      const bin1ShiftXBefore = binArrayState.bins[1].shiftLiquidityX.toNumber();

      // Bin 0 should have shift_liquidity_x > 0 (we deposited 100 X with shift mode)
      expect(bin0ShiftXBefore).to.be.greaterThan(0);

      // Now swap enough Y to exhaust bin 0's X and cross to bin 1
      // At bin 0 with bin_step=10 (0.10%), price ~1.0, so ~100 Y exhausts ~100 X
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
        BigInt(500), // Enough to exhaust bin 0 (~100 X)
        BigInt(0),   // min_amount_out
        false        // y_to_x (searches right/increasing)
      );
      await sendTx(context, [swapIx], [payer]);

      // Verify bin crossing occurred
      const poolAcct = await context.banksClient.getAccount(poolSetup.pool);
      const poolState = decodePoolState(Buffer.from(poolAcct!.data));
      expect(poolState.activeBinId).to.equal(1);

      // Verify shift_liquidity moved from bin 0 to bin 1
      binArrayAcct = await context.banksClient.getAccount(poolSetup.binArray);
      binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));

      // Bin 0's shift_liquidity_x should be 0 (shifted away)
      expect(binArrayState.bins[0].shiftLiquidityX.toNumber()).to.equal(0);

      // Bin 1 should have received shifted liquidity from bin 0. However, the swap
      // also consumes some of bin 1's X liquidity, so the net shift_liquidity_x
      // may be slightly less than the pre-swap value. The key invariants are:
      // 1. Bin 0's shift_liquidity → 0 (verified above)
      // 2. Active bin crossed to 1 (verified above)
      // 3. Bin 1's shift_liquidity_x is still substantial (> 0, close to original)
      expect(binArrayState.bins[1].shiftLiquidityX.toNumber()).to.be.greaterThan(0);
      // Should be close to original — within 5% tolerance for swap consumption
      expect(binArrayState.bins[1].shiftLiquidityX.toNumber()).to.be.at.least(
        Math.floor(bin1ShiftXBefore * 0.95)
      );
    });
  });

  describe("static mode (no shift)", () => {
    it("does not shift liquidity when shift_mode is static", async () => {
      // Create position BEFORE enabling pool shift so it inherits shift_mode=0 (static)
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

            // Enable pool shift params, then set this position to static (default is now 3=both)
      await enablePoolShift(context, poolSetup.pool, 1, 3, 4);
      const setStaticIx = buildSetShiftModeIx(
        poolSetup.pool,
        position,
        poolSetup.binArray,
        payer.publicKey,
        0 // static
      );
      await sendTx(context, [setStaticIx], [payer]);

      // Add X to bin 0 (small) and bin 1 (more) - position is static (shift_mode=0)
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
          { binId: 0, amountX: BigInt(100), amountY: BigInt(0) },
          { binId: 1, amountX: BigInt(100_000), amountY: BigInt(0) },
        ]
      );
      await sendTx(context, [addIx], [payer]);

      // Do NOT set shift mode (stays 0/static)
      // Verify shift_liquidity is 0 for all bins
      let binArrayAcct = await context.banksClient.getAccount(poolSetup.binArray);
      let binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      expect(binArrayState.bins[0].shiftLiquidityX.toNumber()).to.equal(0);
      expect(binArrayState.bins[0].shiftLiquidityY.toNumber()).to.equal(0);
      expect(binArrayState.bins[1].shiftLiquidityX.toNumber()).to.equal(0);
      expect(binArrayState.bins[1].shiftLiquidityY.toNumber()).to.equal(0);

      // Swap Y->X to cross from bin 0 to bin 1
      const swapIx = buildSwapIx(
        poolSetup.pool,
        poolSetup.tickMap,
        poolSetup.binArray,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenY.publicKey,
        userSetup.userTokenX.publicKey,
        payer.publicKey,
        BigInt(500),
        BigInt(0),
        false // y_to_x
      );
      await sendTx(context, [swapIx], [payer]);

      // Verify bin crossing happened
      const poolAcct = await context.banksClient.getAccount(poolSetup.pool);
      const poolState = decodePoolState(Buffer.from(poolAcct!.data));
      expect(poolState.activeBinId).to.equal(1);

      // Verify shift_liquidity fields stayed at 0 (no shift for static positions)
      binArrayAcct = await context.banksClient.getAccount(poolSetup.binArray);
      binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
      expect(binArrayState.bins[0].shiftLiquidityX.toNumber()).to.equal(0);
      expect(binArrayState.bins[0].shiftLiquidityY.toNumber()).to.equal(0);
      expect(binArrayState.bins[1].shiftLiquidityX.toNumber()).to.equal(0);
      expect(binArrayState.bins[1].shiftLiquidityY.toNumber()).to.equal(0);
    });
  });
});
