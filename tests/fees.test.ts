import { startAnchor, ProgramTestContext } from "solana-bankrun";
import { Keypair } from "@solana/web3.js";
import { expect } from "chai";
import BN from "bn.js";

import {
  initializeFullPool,
  setupUserTokens,
  sendTx,
  buildAddLiquidityIx,
  buildSwapIx,
  buildClaimFeesIx,
  buildInitializePositionIx,
  getPositionAddress,
  decodeBinArray,
  decodePosition,
  getTokenBalance,
  isActiveBinSet,
  PoolSetup,
  UserSetup,
} from "./helpers";

describe("MnM AMM - Per-bin Fees (H-05)", () => {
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

  it("only active bins earn fees, inactive bins earn zero", async () => {
    // Setup: LP deposits Y into bin 0 (active for x→y swaps) and Y into bin 5 (inactive)
    const activeBinId = 0;
    const inactiveBinId = 5;
    const depositY = BigInt(1_000_000);

    const [position] = getPositionAddress(
      poolSetup.pool,
      payer.publicKey,
      activeBinId
    );

    // Initialize position covering bins 0-5
    const initPosIx = buildInitializePositionIx(
      poolSetup.pool,
      position,
      payer.publicKey,
      activeBinId
    );
    await sendTx(context, [initPosIx], [payer]);

    // Add liquidity to both bins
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
        { binId: activeBinId, amountX: BigInt(0), amountY: depositY },
        { binId: inactiveBinId, amountX: BigInt(0), amountY: depositY },
      ]
    );
    await sendTx(context, [addIx], [payer]);

    // Verify active_bins bits set for both
    let binArrayAcct = await context.banksClient.getAccount(poolSetup.binArray);
    let binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
    expect(isActiveBinSet(binArrayState.activeBins, activeBinId)).to.be.true;
    expect(isActiveBinSet(binArrayState.activeBins, inactiveBinId)).to.be.true;

    // Swap X→Y in bin 0 (active bin) to generate fees
    // This only goes through bin 0, so only bin 0 earns LP fees
    const swapAmount = BigInt(500_000);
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
      true // x→y
    );
    await sendTx(context, [swapIx], [payer]);

    // Verify bin 0 has fee_growth > 0 but bin 5 has fee_growth = 0
    binArrayAcct = await context.banksClient.getAccount(poolSetup.binArray);
    binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));

    expect(binArrayState.bins[activeBinId].feeGrowthX.gt(new BN(0))).to.be.true;
    expect(binArrayState.bins[inactiveBinId].feeGrowthX.isZero()).to.be.true;

    // Record balances before claiming
    const userXBefore = await getTokenBalance(context, userSetup.userTokenX.publicKey);
    const userYBefore = await getTokenBalance(context, userSetup.userTokenY.publicKey);

    // Claim fees — should only get fees from bin 0 (per-bin), not bin 5
    const claimIx = buildClaimFeesIx(
      poolSetup.pool,
      position,
      poolSetup.binArray,
      poolSetup.mintX.publicKey,
      poolSetup.mintY.publicKey,
      poolSetup.vaultX,
      poolSetup.vaultY,
      userSetup.userTokenX.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey
    );
    await sendTx(context, [claimIx], [payer]);

    const userXAfter = await getTokenBalance(context, userSetup.userTokenX.publicKey);
    const feesReceived = userXAfter - userXBefore;

    // Fees should be > 0 (from bin 0's LP fee share)
    expect(feesReceived > BigInt(0)).to.be.true;

    // Verify position checkpoints were updated
    const posAcct = await context.banksClient.getAccount(position);
    const posState = decodePosition(Buffer.from(posAcct!.data));

    // Checkpoint for bin 0 (pos_index 0) should match current bin fee growth
    expect(posState.feeCheckpointX[0].eq(binArrayState.bins[activeBinId].feeGrowthX)).to.be.true;
    // Checkpoint for bin 5 (pos_index 5) should be zero (no fee growth in bin 5)
    expect(posState.feeCheckpointX[5].isZero()).to.be.true;

    // fees_owed should be reset to 0
    expect(posState.feesOwedX.isZero()).to.be.true;
    expect(posState.feesOwedY.isZero()).to.be.true;
  });

  it("fees accumulate correctly across multiple swaps", async () => {
    const binId = 0;
    const depositY = BigInt(10_000_000);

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

    // Do two swaps with different amounts to accumulate fees
    const swapAmounts = [BigInt(100_000), BigInt(200_000)];
    for (const amount of swapAmounts) {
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
        amount,
        BigInt(0),
        true
      );
      await sendTx(context, [swapIx], [payer]);
    }

    // Claim fees
    const userXBefore = await getTokenBalance(context, userSetup.userTokenX.publicKey);

    const claimIx = buildClaimFeesIx(
      poolSetup.pool,
      position,
      poolSetup.binArray,
      poolSetup.mintX.publicKey,
      poolSetup.mintY.publicKey,
      poolSetup.vaultX,
      poolSetup.vaultY,
      userSetup.userTokenX.publicKey,
      userSetup.userTokenY.publicKey,
      payer.publicKey
    );
    await sendTx(context, [claimIx], [payer]);

    const userXAfter = await getTokenBalance(context, userSetup.userTokenX.publicKey);
    const totalFees = userXAfter - userXBefore;

    // Should have earned fees from both swaps
    expect(totalFees > BigInt(0)).to.be.true;

    // Verify position state shows checkpoints are up to date (second claim would yield zero)
    const posAcct = await context.banksClient.getAccount(position);
    const posState = decodePosition(Buffer.from(posAcct!.data));

    // Checkpoints should match current bin fee growth (no pending fees)
    const binArrayAcct = await context.banksClient.getAccount(poolSetup.binArray);
    const binArrayState = decodeBinArray(Buffer.from(binArrayAcct!.data));
    expect(posState.feeCheckpointX[0].eq(binArrayState.bins[binId].feeGrowthX)).to.be.true;

    // fees_owed should be zero (already claimed)
    expect(posState.feesOwedX.isZero()).to.be.true;
    expect(posState.feesOwedY.isZero()).to.be.true;
  });
});
