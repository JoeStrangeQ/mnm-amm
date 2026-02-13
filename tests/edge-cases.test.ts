import { startAnchor, ProgramTestContext } from "solana-bankrun";
import { Keypair, SystemProgram } from "@solana/web3.js";
import { expect } from "chai";

import {
  initializeFullPool,
  setupUserTokens,
  sendTx,
  sendTxExpectFail,
  buildAddLiquidityIx,
  buildRemoveLiquidityIx,
  buildInitializePositionIx,
  buildInitializePoolIx,
  buildSwapIx,
  buildClaimFeesIx,
  buildSetShiftModeIx,
  getPoolAddress,
  getPositionAddress,
  getInstructionDiscriminator,
  decodePoolState,
  decodePosition,
  getTokenBalance,
  createMint,
  enablePoolShift,
  PoolSetup,
  UserSetup,
  PROGRAM_ID,
  LiquidityParam,
} from "./helpers";
import { PublicKey, TransactionInstruction } from "@solana/web3.js";

// ============================================================================
// Instruction builders not yet in helpers
// ============================================================================

function buildPausePoolIx(
  pool: PublicKey,
  authority: PublicKey
): TransactionInstruction {
  const disc = getInstructionDiscriminator("pause_pool");
  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    programId: PROGRAM_ID,
    data: disc,
  });
}

function buildClosePositionIx(
  pool: PublicKey,
  position: PublicKey,
  owner: PublicKey
): TransactionInstruction {
  const disc = getInstructionDiscriminator("close_position");
  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: false },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
    ],
    programId: PROGRAM_ID,
    data: disc,
  });
}

describe("MnM AMM - Edge Cases", () => {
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

  // --------------------------------------------------------------------------
  // 1. Zero-amount swap should fail with SwapAmountTooSmall
  // --------------------------------------------------------------------------
  it("rejects zero-amount swap", async () => {
    // Deposit some Y so the pool has liquidity
    const binId = 0;
    const [position] = getPositionAddress(poolSetup.pool, payer.publicKey, binId);
    const initPosIx = buildInitializePositionIx(poolSetup.pool, position, payer.publicKey, binId);
    await sendTx(context, [initPosIx], [payer]);

    const addIx = buildAddLiquidityIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray, position,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      [{ binId, amountX: BigInt(0), amountY: BigInt(10_000) }]
    );
    await sendTx(context, [addIx], [payer]);

    const swapIx = buildSwapIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      BigInt(0), // zero amount
      BigInt(0),
      true
    );

    const result = await sendTxExpectFail(context, [swapIx], [payer]);
    expect(result).to.not.be.null;
  });

  // --------------------------------------------------------------------------
  // 2. Swap with zero minAmountOut should succeed
  // --------------------------------------------------------------------------
  it("allows swap with zero minAmountOut", async () => {
    const binId = 0;
    const [position] = getPositionAddress(poolSetup.pool, payer.publicKey, binId);
    const initPosIx = buildInitializePositionIx(poolSetup.pool, position, payer.publicKey, binId);
    await sendTx(context, [initPosIx], [payer]);

    const addIx = buildAddLiquidityIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray, position,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      [{ binId, amountX: BigInt(0), amountY: BigInt(100_000) }]
    );
    await sendTx(context, [addIx], [payer]);

    const swapIx = buildSwapIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      BigInt(100),
      BigInt(0), // zero min_amount_out -- user's choice, no slippage protection
      true
    );

    // Should succeed
    await sendTx(context, [swapIx], [payer]);

    const userYAfter = await getTokenBalance(context, userSetup.userTokenY.publicKey);
    // User started with 10M Y, deposited 100K, should have received some back from swap
    expect(userYAfter > BigInt(10_000_000) - BigInt(100_000)).to.be.true;
  });

  // --------------------------------------------------------------------------
  // 3. Max u64 deposit should fail gracefully (not panic)
  // --------------------------------------------------------------------------
  it("rejects add_liquidity with u64::MAX amount gracefully", async () => {
    const binId = 0;
    const [position] = getPositionAddress(poolSetup.pool, payer.publicKey, binId);
    const initPosIx = buildInitializePositionIx(poolSetup.pool, position, payer.publicKey, binId);
    await sendTx(context, [initPosIx], [payer]);

    // User only has 10M tokens, so u64::MAX should fail (insufficient balance)
    const maxU64 = BigInt("18446744073709551615");
    const addIx = buildAddLiquidityIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray, position,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      [{ binId, amountX: maxU64, amountY: BigInt(0) }]
    );

    const result = await sendTxExpectFail(context, [addIx], [payer]);
    expect(result).to.not.be.null;
  });

  // --------------------------------------------------------------------------
  // 5. Duplicate add_liquidity to same bin should accumulate
  // --------------------------------------------------------------------------
  it("accumulates liquidity on duplicate add_liquidity to same bin", async () => {
    const binId = 0;
    const [position] = getPositionAddress(poolSetup.pool, payer.publicKey, binId);
    const initPosIx = buildInitializePositionIx(poolSetup.pool, position, payer.publicKey, binId);
    await sendTx(context, [initPosIx], [payer]);

    // First deposit: 1000 X + 1000 Y
    const addIx1 = buildAddLiquidityIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray, position,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      [{ binId, amountX: BigInt(1000), amountY: BigInt(1000) }]
    );
    await sendTx(context, [addIx1], [payer]);

    // Second deposit to same bin: 2000 X + 500 Y (different amounts to avoid duplicate tx hash)
    const addIx2 = buildAddLiquidityIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray, position,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      [{ binId, amountX: BigInt(2000), amountY: BigInt(500) }]
    );
    await sendTx(context, [addIx2], [payer]);

    // Vault should hold 3000 X and 1500 Y
    const vaultX = await getTokenBalance(context, poolSetup.vaultX);
    const vaultY = await getTokenBalance(context, poolSetup.vaultY);
    expect(vaultX).to.equal(BigInt(3000));
    expect(vaultY).to.equal(BigInt(1500));

    // Position shares should be 4500 (2000 from first + 2500 from second)
    const posAcct = await context.banksClient.getAccount(position);
    const posState = decodePosition(Buffer.from(posAcct!.data));
    expect(posState.liquidityShares[0].toNumber()).to.equal(4500);
  });

  // --------------------------------------------------------------------------
  // 6. Remove more liquidity than exists should fail
  // --------------------------------------------------------------------------
  it("rejects removing more liquidity than exists", async () => {
    const binId = 0;
    const [position] = getPositionAddress(poolSetup.pool, payer.publicKey, binId);
    const initPosIx = buildInitializePositionIx(poolSetup.pool, position, payer.publicKey, binId);
    await sendTx(context, [initPosIx], [payer]);

    // Deposit 1000 + 1000 = 2000 shares
    const addIx = buildAddLiquidityIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray, position,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      [{ binId, amountX: BigInt(1000), amountY: BigInt(1000) }]
    );
    await sendTx(context, [addIx], [payer]);

    // Try to remove 5000 shares (only 2000 exist)
    const removeIx = buildRemoveLiquidityIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray, position,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      [binId],
      [BigInt(5000)]
    );

    const result = await sendTxExpectFail(context, [removeIx], [payer]);
    expect(result).to.not.be.null;
  });

  // --------------------------------------------------------------------------
  // 7. Claim fees when no fees owed should succeed (no-op)
  // --------------------------------------------------------------------------
  it("claim_fees succeeds as no-op when no fees owed", async () => {
    const binId = 0;
    const [position] = getPositionAddress(poolSetup.pool, payer.publicKey, binId);
    const initPosIx = buildInitializePositionIx(poolSetup.pool, position, payer.publicKey, binId);
    await sendTx(context, [initPosIx], [payer]);

    // Deposit some liquidity but do no swaps -> no fees generated
    const addIx = buildAddLiquidityIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray, position,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      [{ binId, amountX: BigInt(1000), amountY: BigInt(1000) }]
    );
    await sendTx(context, [addIx], [payer]);

    // Claim fees -- should succeed with 0 transfer
    const claimIx = buildClaimFeesIx(
      poolSetup.pool, position, poolSetup.binArray,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey
    );
    await sendTx(context, [claimIx], [payer]);

    // Verify no tokens were transferred (vault unchanged)
    const vaultX = await getTokenBalance(context, poolSetup.vaultX);
    const vaultY = await getTokenBalance(context, poolSetup.vaultY);
    expect(vaultX).to.equal(BigInt(1000));
    expect(vaultY).to.equal(BigInt(1000));
  });

  // --------------------------------------------------------------------------
  // 8. Unauthorized pause — non-authority tries to pause, should fail
  // --------------------------------------------------------------------------
  it("rejects pause from non-authority", async () => {
    const attacker = Keypair.generate();

    const pauseIx = buildPausePoolIx(poolSetup.pool, attacker.publicKey);

    // Fund the attacker just enough for transaction fees
    const fundIx = SystemProgram.transfer({
      fromPubkey: payer.publicKey,
      toPubkey: attacker.publicKey,
      lamports: 100_000_000,
    });
    await sendTx(context, [fundIx], [payer]);

    const result = await sendTxExpectFail(context, [pauseIx], [attacker]);
    expect(result).to.not.be.null;
  });

  // --------------------------------------------------------------------------
  // 9. Swap on paused pool should fail
  // --------------------------------------------------------------------------
  it("rejects swap on paused pool", async () => {
    // Add liquidity first
    const binId = 0;
    const [position] = getPositionAddress(poolSetup.pool, payer.publicKey, binId);
    const initPosIx = buildInitializePositionIx(poolSetup.pool, position, payer.publicKey, binId);
    await sendTx(context, [initPosIx], [payer]);

    const addIx = buildAddLiquidityIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray, position,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      [{ binId, amountX: BigInt(0), amountY: BigInt(100_000) }]
    );
    await sendTx(context, [addIx], [payer]);

    // Pause pool (payer is the authority)
    const pauseIx = buildPausePoolIx(poolSetup.pool, payer.publicKey);
    await sendTx(context, [pauseIx], [payer]);

    // Verify pool is paused
    const poolAcct = await context.banksClient.getAccount(poolSetup.pool);
    const poolState = decodePoolState(Buffer.from(poolAcct!.data));
    expect(poolState.isPaused).to.equal(1);

    // Try to swap on paused pool
    const swapIx = buildSwapIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      BigInt(100),
      BigInt(0),
      true
    );

    const result = await sendTxExpectFail(context, [swapIx], [payer]);
    expect(result).to.not.be.null;
  });

  // --------------------------------------------------------------------------
  // 10. Invalid shift mode (mode=4) should fail
  // --------------------------------------------------------------------------
  it("rejects set_shift_mode with mode=4", async () => {
    // Enable shifting on the pool first
    await enablePoolShift(context, poolSetup.pool);

    const binId = 0;
    const [position] = getPositionAddress(poolSetup.pool, payer.publicKey, binId);
    const initPosIx = buildInitializePositionIx(poolSetup.pool, position, payer.publicKey, binId);
    await sendTx(context, [initPosIx], [payer]);

    // Add liquidity so position has shares
    const addIx = buildAddLiquidityIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray, position,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      [{ binId, amountX: BigInt(1000), amountY: BigInt(1000) }]
    );
    await sendTx(context, [addIx], [payer]);

    // Try mode=4 (invalid -- must be 0-3)
    const shiftIx = buildSetShiftModeIx(
      poolSetup.pool, position, poolSetup.binArray, payer.publicKey, 4
    );

    const result = await sendTxExpectFail(context, [shiftIx], [payer]);
    expect(result).to.not.be.null;
  });

  // --------------------------------------------------------------------------
  // 11. Close position with remaining liquidity should fail
  // --------------------------------------------------------------------------
  it("rejects close_position with remaining liquidity", async () => {
    const binId = 0;
    const [position] = getPositionAddress(poolSetup.pool, payer.publicKey, binId);
    const initPosIx = buildInitializePositionIx(poolSetup.pool, position, payer.publicKey, binId);
    await sendTx(context, [initPosIx], [payer]);

    // Add liquidity
    const addIx = buildAddLiquidityIx(
      poolSetup.pool, poolSetup.tickMap, poolSetup.binArray, position,
      poolSetup.mintX.publicKey, poolSetup.mintY.publicKey,
      poolSetup.vaultX, poolSetup.vaultY,
      userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
      payer.publicKey,
      [{ binId, amountX: BigInt(1000), amountY: BigInt(1000) }]
    );
    await sendTx(context, [addIx], [payer]);

    // Try to close position (should fail -- still has liquidity)
    const closeIx = buildClosePositionIx(poolSetup.pool, position, payer.publicKey);

    const result = await sendTxExpectFail(context, [closeIx], [payer]);
    expect(result).to.not.be.null;
  });

  // --------------------------------------------------------------------------
  // 12. Initialize pool with fee = 1000 bps should fail
  // --------------------------------------------------------------------------
  it("rejects initialize_pool with protocol_fee_bps = 1000", async () => {
    const mintX = await createMint(context, payer, payer.publicKey);
    const mintY = await createMint(context, payer, payer.publicKey);

    const [pool] = getPoolAddress(mintX.publicKey, mintY.publicKey, 10);

    const ix = buildInitializePoolIx(
      pool,
      mintX.publicKey,
      mintY.publicKey,
      payer.publicKey,
      10,
      0,
      1000, // 1000 bps = 10%, should fail (< 1000 required)
      30
    );

    const result = await sendTxExpectFail(context, [ix], [payer]);
    expect(result).to.not.be.null;
  });

  // --------------------------------------------------------------------------
  // 13. Initialize pool with bin_step = 0 should fail
  // --------------------------------------------------------------------------
  it("rejects initialize_pool with bin_step = 0", async () => {
    const mintX = await createMint(context, payer, payer.publicKey);
    const mintY = await createMint(context, payer, payer.publicKey);

    const [pool] = getPoolAddress(mintX.publicKey, mintY.publicKey, 0);

    const ix = buildInitializePoolIx(
      pool,
      mintX.publicKey,
      mintY.publicKey,
      payer.publicKey,
      0,
      0,
      10,
      30
    );

    const result = await sendTxExpectFail(context, [ix], [payer]);
    expect(result).to.not.be.null;
  });
});
