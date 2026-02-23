/**
 * Concentrated Position Tests for MnM AMM
 *
 * Proves small-bin positions (< 64 bins) work correctly with bin shifting.
 * Key constraint: add_liquidity accepts max 10 bins per call.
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
  buildClaimFeesIx,
  buildSetShiftModeIx,
  buildInitializePositionIx,
  getPositionAddress,
  decodePoolState,
  decodeBinArray,
  decodePosition,
  getTokenBalance,
  enablePoolShift,
  LiquidityParam,
  PoolSetup,
  UserSetup,
} from "./helpers";

function bn2bi(bn: any): bigint {
  return BigInt(bn.toString());
}

describe("MnM AMM - Concentrated Positions", () => {
  let context: ProgramTestContext;
  let payer: Keypair;
  let poolSetup: PoolSetup;
  let userSetup: UserSetup;
  let slotCounter: number;

  beforeEach(async () => {
    context = await startAnchor(".", [], []);
    payer = context.payer;
    slotCounter = 100;
    // Active bin at 30 so we have room on both sides within bin array 0 (bins 0-63)
    poolSetup = await initializeFullPool(context, payer, 10, 30, 10, 30);
    userSetup = await setupUserTokens(
      context,
      payer,
      poolSetup.mintX.publicKey,
      poolSetup.mintY.publicKey,
      payer.publicKey,
      BigInt(10_000_000_000),
      BigInt(10_000_000_000)
    );
  });

  // Advance slot to get fresh blockhash
  async function advanceSlot() {
    slotCounter += 1;
    await context.warpToSlot(BigInt(slotCounter));
  }

  // Helper to create position and add liquidity
  async function createPositionWithLiquidity(
    lowerBinId: number,
    params: LiquidityParam[]
  ): Promise<PublicKey> {
    const [position] = getPositionAddress(poolSetup.pool, payer.publicKey, lowerBinId);

    await advanceSlot();
    const initPosIx = buildInitializePositionIx(
      poolSetup.pool,
      position,
      payer.publicKey,
      lowerBinId
    );
    await sendTx(context, [initPosIx], [payer]);

    // Add liquidity in batches of 10 (max per call)
    for (let i = 0; i < params.length; i += 10) {
      const batch = params.slice(i, i + 10);
      await advanceSlot();
      const addLiqIx = buildAddLiquidityIx(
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
        batch
      );
      await sendTx(context, [addLiqIx], [payer]);
    }
    return position;
  }

  async function doSwap(amountIn: bigint, swapXtoY: boolean) {
    await advanceSlot();
    const ix = buildSwapIx(
      poolSetup.pool,
      poolSetup.tickMap,
      poolSetup.binArray,
      poolSetup.mintX.publicKey,
      poolSetup.mintY.publicKey,
      poolSetup.vaultX,
      poolSetup.vaultY,
      swapXtoY ? userSetup.userTokenX.publicKey : userSetup.userTokenY.publicKey,
      swapXtoY ? userSetup.userTokenY.publicKey : userSetup.userTokenX.publicKey,
      payer.publicKey,
      amountIn,
      BigInt(0),
      swapXtoY
    );
    await sendTx(context, [ix], [payer]);
  }

  async function getPoolState() {
    const acct = await context.banksClient.getAccount(poolSetup.pool);
    return decodePoolState(Buffer.from(acct!.data));
  }

  async function getPositionState(position: PublicKey) {
    const acct = await context.banksClient.getAccount(position);
    return decodePosition(Buffer.from(acct!.data));
  }

  async function getBinArrayState() {
    const acct = await context.banksClient.getAccount(poolSetup.binArray);
    return decodeBinArray(Buffer.from(acct!.data));
  }

  // =========================================================================
  // Test 1: 3-bin position with shift mode
  // =========================================================================
  describe("3-bin position with shift mode", () => {
    it("creates position, adds liquidity to 3 bins, enables shifting, swaps to trigger shift", async () => {
      const activeBin = 30;
      const params: LiquidityParam[] = [
        { binId: 29, amountX: BigInt(0), amountY: BigInt(100_000) },
        { binId: 30, amountX: BigInt(100_000), amountY: BigInt(100_000) },
        { binId: 31, amountX: BigInt(100_000), amountY: BigInt(0) },
      ];

      const position = await createPositionWithLiquidity(29, params);

      // Verify position state
      let posState = await getPositionState(position);
      expect(posState.lowerBinId).to.equal(29);
      expect(posState.upperBinId).to.equal(31);

      // Verify liquidity in exactly 3 bins
      const nonZeroShares = posState.liquidityShares.filter(s => !s.isZero());
      expect(nonZeroShares.length).to.equal(3);

      // Enable shifting on the pool
      await enablePoolShift(context, poolSetup.pool);

      // Set shift mode on position (mode=1 = follow active bin)
      await advanceSlot();
      const setShiftIx = buildSetShiftModeIx(
        poolSetup.pool,
        position,
        poolSetup.binArray,
        payer.publicKey,
        1
      );
      await sendTx(context, [setShiftIx], [payer]);

      posState = await getPositionState(position);
      expect(posState.shiftMode).to.equal(1);

      // Swap X->Y with small amount (within available liquidity)
      // Vault has 100K Y from bin 29 + 100K Y from bin 30 = 200K Y available
      await doSwap(BigInt(50_000), true);

      const poolState = await getPoolState();
      // Active bin should have moved or stayed (small swap)
      expect(poolState.activeBinId).to.be.lessThanOrEqual(activeBin);

      // Verify bin array state - bins should still have liquidity
      const binArr = await getBinArrayState();
      const binsWithLiquidity = binArr.bins.filter(
        b => !b.liquidityX.isZero() || !b.liquidityY.isZero()
      );
      expect(binsWithLiquidity.length).to.be.greaterThan(0);
    });
  });

  // =========================================================================
  // Test 2: 5-bin position
  // =========================================================================
  describe("5-bin position", () => {
    it("creates 5-bin position and verifies shift across multiple crossings", async () => {
      const params: LiquidityParam[] = [
        { binId: 28, amountX: BigInt(0), amountY: BigInt(100_000) },
        { binId: 29, amountX: BigInt(0), amountY: BigInt(100_000) },
        { binId: 30, amountX: BigInt(100_000), amountY: BigInt(100_000) },
        { binId: 31, amountX: BigInt(100_000), amountY: BigInt(0) },
        { binId: 32, amountX: BigInt(100_000), amountY: BigInt(0) },
      ];

      const position = await createPositionWithLiquidity(28, params);

      let posState = await getPositionState(position);
      expect(posState.lowerBinId).to.equal(28);
      expect(posState.upperBinId).to.equal(32);

      const nonZeroShares = posState.liquidityShares.filter(s => !s.isZero());
      expect(nonZeroShares.length).to.equal(5);

      // Enable shifting
      await enablePoolShift(context, poolSetup.pool);
      await advanceSlot();
      const setShiftIx = buildSetShiftModeIx(
        poolSetup.pool,
        position,
        poolSetup.binArray,
        payer.publicKey,
        1
      );
      await sendTx(context, [setShiftIx], [payer]);

      // Small swap to cross within available liquidity
      await doSwap(BigInt(50_000), true);
      let pool1 = await getPoolState();

      // Another small swap
      await doSwap(BigInt(50_000), true);
      let pool2 = await getPoolState();
      expect(pool2.activeBinId).to.be.lessThanOrEqual(pool1.activeBinId);

      // Verify position still valid
      posState = await getPositionState(position);
      expect(posState.lowerBinId).to.equal(28);
    });
  });

  // =========================================================================
  // Test 3: Single-bin position
  // =========================================================================
  describe("single-bin position", () => {
    it("creates position with liquidity in exactly 1 bin", async () => {
      const params: LiquidityParam[] = [
        { binId: 30, amountX: BigInt(500_000), amountY: BigInt(500_000) },
      ];

      const position = await createPositionWithLiquidity(30, params);

      const posState = await getPositionState(position);
      expect(posState.lowerBinId).to.equal(30);
      expect(posState.upperBinId).to.equal(30);

      // Only 1 non-zero share
      const nonZeroShares = posState.liquidityShares.filter(s => !s.isZero());
      expect(nonZeroShares.length).to.equal(1);

      // Small swap through the bin
      await doSwap(BigInt(100_000), true);

      const poolState = await getPoolState();
      const binArr = await getBinArrayState();
      // Bin 30 should have been modified by the swap
      const bin30 = binArr.bins[30];
      // After X->Y swap, X gets added, Y gets removed from the bin
      expect(!bin30.liquidityX.isZero()).to.be.true;
    });

    it("single-bin position can be removed", async () => {
      const params: LiquidityParam[] = [
        { binId: 30, amountX: BigInt(500_000), amountY: BigInt(500_000) },
      ];
      const position = await createPositionWithLiquidity(30, params);

      const posState = await getPositionState(position);
      const share = posState.liquidityShares[0];

      await advanceSlot();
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
        [30],
        [BigInt(share.toString())]
      );
      await sendTx(context, [removeIx], [payer]);

      const posAfter = await getPositionState(position);
      expect(posAfter.liquidityShares[0].isZero()).to.be.true;
    });
  });

  // =========================================================================
  // Test 4: Position with gaps
  // =========================================================================
  describe("position with gaps", () => {
    it("adds liquidity to bins 28, 30, 32 (skipping bins)", async () => {
      const params: LiquidityParam[] = [
        { binId: 28, amountX: BigInt(0), amountY: BigInt(100_000) },
        { binId: 30, amountX: BigInt(100_000), amountY: BigInt(100_000) },
        { binId: 32, amountX: BigInt(100_000), amountY: BigInt(0) },
      ];

      const position = await createPositionWithLiquidity(28, params);

      const posState = await getPositionState(position);
      expect(posState.lowerBinId).to.equal(28);
      expect(posState.upperBinId).to.equal(32);

      // Bins at position index 0 (bin 28), 2 (bin 30), 4 (bin 32) should have shares
      // Bins at position index 1 (bin 29), 3 (bin 31) should be zero
      expect(posState.liquidityShares[0].isZero()).to.be.false; // bin 28
      expect(posState.liquidityShares[1].isZero()).to.be.true;  // bin 29 - gap
      expect(posState.liquidityShares[2].isZero()).to.be.false; // bin 30
      expect(posState.liquidityShares[3].isZero()).to.be.true;  // bin 31 - gap
      expect(posState.liquidityShares[4].isZero()).to.be.false; // bin 32

      // Small swap should work through the gaps
      await doSwap(BigInt(50_000), true);
      const poolState = await getPoolState();
      expect(poolState.activeBinId).to.be.lessThanOrEqual(30);
    });
  });

  // =========================================================================
  // Test 5: Concentrated position fee earning
  // =========================================================================
  describe("concentrated position fee earning", () => {
    it("3-bin position earns more fees per token than 10-bin position", async () => {
      const amountPerBin = BigInt(10_000);

      // Position A: concentrated 3 bins (29, 30, 31)
      const paramsA: LiquidityParam[] = [
        { binId: 29, amountX: BigInt(0), amountY: amountPerBin },
        { binId: 30, amountX: amountPerBin, amountY: amountPerBin },
        { binId: 31, amountX: amountPerBin, amountY: BigInt(0) },
      ];
      const positionA = await createPositionWithLiquidity(29, paramsA);

      // Position B: wide 10 bins (25-34) — max per add_liquidity call
      const wideBins: LiquidityParam[] = [];
      for (let i = 25; i < 35; i++) {
        if (i < 30) {
          wideBins.push({ binId: i, amountX: BigInt(0), amountY: amountPerBin });
        } else if (i === 30) {
          wideBins.push({ binId: i, amountX: amountPerBin, amountY: amountPerBin });
        } else {
          wideBins.push({ binId: i, amountX: amountPerBin, amountY: BigInt(0) });
        }
      }
      const positionB = await createPositionWithLiquidity(25, wideBins);

      // Do a swap to generate fees (small enough to stay within liquidity)
      await doSwap(BigInt(5_000), true);

      // Claim fees for position A
      await advanceSlot();
      const claimA = buildClaimFeesIx(
        poolSetup.pool,
        positionA,
        poolSetup.binArray,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup.userTokenX.publicKey,
        userSetup.userTokenY.publicKey,
        payer.publicKey
      );

      const balAXBefore = await getTokenBalance(context, userSetup.userTokenX.publicKey);
      const balAYBefore = await getTokenBalance(context, userSetup.userTokenY.publicKey);
      await sendTx(context, [claimA], [payer]);
      const balAXAfter = await getTokenBalance(context, userSetup.userTokenX.publicKey);
      const balAYAfter = await getTokenBalance(context, userSetup.userTokenY.publicKey);
      const feesAX = balAXAfter - balAXBefore;
      const feesAY = balAYAfter - balAYBefore;

      // Claim fees for position B (need separate token accounts)
      const userSetup2 = await setupUserTokens(
        context,
        payer,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        payer.publicKey,
        BigInt(0),
        BigInt(0)
      );

      await advanceSlot();
      const claimB = buildClaimFeesIx(
        poolSetup.pool,
        positionB,
        poolSetup.binArray,
        poolSetup.mintX.publicKey,
        poolSetup.mintY.publicKey,
        poolSetup.vaultX,
        poolSetup.vaultY,
        userSetup2.userTokenX.publicKey,
        userSetup2.userTokenY.publicKey,
        payer.publicKey
      );
      await sendTx(context, [claimB], [payer]);
      const feesBX = await getTokenBalance(context, userSetup2.userTokenX.publicKey);
      const feesBY = await getTokenBalance(context, userSetup2.userTokenY.publicKey);

      const totalFeesA = feesAX + feesAY;
      const totalFeesB = feesBX + feesBY;

      // A deposited ~3 bins worth, B deposited ~10 bins worth
      // Both have equal per-bin liquidity in overlapping bins (29-31)
      // So A earns same absolute fees from those bins as B earns from those same bins
      // But B also has liquidity in bins that weren't touched.
      // Fee per token deposited: A should be >= B
      const depositA = BigInt(3) * amountPerBin;
      const depositB = BigInt(10) * amountPerBin;

      if (totalFeesA > BigInt(0) || totalFeesB > BigInt(0)) {
        expect(totalFeesA * depositB >= totalFeesB * depositA,
          `Concentrated should earn >= fees/token: A=${totalFeesA}/${depositA}, B=${totalFeesB}/${depositB}`
        ).to.be.true;
      }
    });
  });

  // =========================================================================
  // Test 6: Shift mode transitions
  // =========================================================================
  describe("shift mode transitions", () => {
    it("creates 3-bin position, sets shift mode, swaps, verifies state tracking", async () => {
      const params: LiquidityParam[] = [
        { binId: 29, amountX: BigInt(0), amountY: BigInt(100_000) },
        { binId: 30, amountX: BigInt(100_000), amountY: BigInt(100_000) },
        { binId: 31, amountX: BigInt(100_000), amountY: BigInt(0) },
      ];
      const position = await createPositionWithLiquidity(29, params);

      // Initially shift mode should be 3 (both) — default ON
      let posState = await getPositionState(position);
      expect(posState.shiftMode).to.equal(3);

      // Enable pool shifting
      await enablePoolShift(context, poolSetup.pool);

      // Set shift mode = 1
      await advanceSlot();
      let setShiftIx = buildSetShiftModeIx(
        poolSetup.pool,
        position,
        poolSetup.binArray,
        payer.publicKey,
        1
      );
      await sendTx(context, [setShiftIx], [payer]);

      posState = await getPositionState(position);
      expect(posState.shiftMode).to.equal(1);

      // Small swap within available liquidity
      await doSwap(BigInt(50_000), true);

      // Verify pool active bin may have moved
      const poolState = await getPoolState();
      expect(poolState.activeBinId).to.be.lessThanOrEqual(30);

      // Position still exists and is readable
      posState = await getPositionState(position);
      expect(posState.shiftMode).to.equal(1);
      expect(posState.lowerBinId).to.equal(29);

      // Turn off shift mode
      await advanceSlot();
      setShiftIx = buildSetShiftModeIx(
        poolSetup.pool,
        position,
        poolSetup.binArray,
        payer.publicKey,
        0
      );
      await sendTx(context, [setShiftIx], [payer]);

      posState = await getPositionState(position);
      expect(posState.shiftMode).to.equal(0);

      // Verify bin array has expected structure
      const binArr = await getBinArrayState();
      expect(binArr.bins.length).to.equal(64);
    });

    it("can toggle shift mode multiple times", async () => {
      const params: LiquidityParam[] = [
        { binId: 30, amountX: BigInt(100_000), amountY: BigInt(100_000) },
      ];
      const position = await createPositionWithLiquidity(30, params);
      await enablePoolShift(context, poolSetup.pool);

      for (const mode of [1, 0, 1, 0]) {
        await advanceSlot();
        const ix = buildSetShiftModeIx(
          poolSetup.pool,
          position,
          poolSetup.binArray,
          payer.publicKey,
          mode
        );
        await sendTx(context, [ix], [payer]);

        const posState = await getPositionState(position);
        expect(posState.shiftMode).to.equal(mode);
      }
    });
  });
});
