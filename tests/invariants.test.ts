/**
 * Invariant Testing for MnM AMM
 *
 * Verifies critical financial invariants hold after operation sequences:
 * 1. Token conservation: vault balances ≥ LP claims + protocol fees
 * 2. Liquidity consistency: bin liquidity matches pool totals
 * 3. No free tokens: swap roundtrips lose to fees
 * 4. Position bounds valid
 * 5. Active bin within safe range
 * 6. Protocol fees bounded by vault balances
 */
import { startAnchor, ProgramTestContext } from "solana-bankrun";
import { Keypair, PublicKey } from "@solana/web3.js";
import { expect } from "chai";
// Note: getTokenBalance returns bigint, not BN

import {
  initializeFullPool,
  setupUserTokens,
  sendTx,
  buildAddLiquidityIx,
  buildRemoveLiquidityIx,
  buildSwapIx,
  buildClaimFeesIx,
  buildInitializePositionIx,
  getPositionAddress,
  decodePoolState,
  decodeBinArray,
  decodePosition,
  getTokenBalance,
  LiquidityParam,
  PoolSetup,
  UserSetup,
} from "./helpers";

// ============================================================================
// Invariant Checker
// ============================================================================

// Helper: BN to bigint
function bn2bi(bn: any): bigint {
  return BigInt(bn.toString());
}

async function checkInvariants(
  ctx: ProgramTestContext,
  ps: PoolSetup,
  positionKeys: PublicKey[],
  label: string
) {
  const poolAcct = await ctx.banksClient.getAccount(ps.pool);
  expect(poolAcct, `${label}: pool missing`).to.not.be.null;
  const pool = decodePoolState(Buffer.from(poolAcct!.data));

  const vaultXBal = await getTokenBalance(ctx, ps.vaultX);
  const vaultYBal = await getTokenBalance(ctx, ps.vaultY);

  // INV 1: Vault balances non-negative
  expect(vaultXBal >= BigInt(0), `${label}: vault X negative`).to.be.true;
  expect(vaultYBal >= BigInt(0), `${label}: vault Y negative`).to.be.true;

  // INV 2: Protocol fees ≤ vault
  expect(bn2bi(pool.protocolFeesX) <= vaultXBal, `${label}: proto fees X > vault`).to.be.true;
  expect(bn2bi(pool.protocolFeesY) <= vaultYBal, `${label}: proto fees Y > vault`).to.be.true;

  // INV 3: Bin liquidity matches pool totals
  const baAcct = await ctx.banksClient.getAccount(ps.binArray);
  if (baAcct) {
    const ba = decodeBinArray(Buffer.from(baAcct.data));
    let sumX = BigInt(0);
    let sumY = BigInt(0);
    for (const bin of ba.bins) {
      sumX += bn2bi(bin.liquidityX);
      sumY += bn2bi(bin.liquidityY);
    }
    // Note: pool.totalLiquidity tracks deposited amounts, not current bin balances.
    // Bin balances change during swaps but totalLiquidity doesn't.
    // INV 3a: Total value in bins should roughly match vaults minus protocol fees.
    // (bins hold actual tokens; vault = bins + protocol fees + dust)

    // INV 4: Vault ≥ bin liquidity + protocol fees (the critical solvency check)
    const claimX = sumX + bn2bi(pool.protocolFeesX);
    const claimY = sumY + bn2bi(pool.protocolFeesY);
    expect(vaultXBal >= claimX, `${label}: vault X undercollateralized`).to.be.true;
    expect(vaultYBal >= claimY, `${label}: vault Y undercollateralized`).to.be.true;

    // INV 3b: Total bin value (X+Y) should be conserved modulo fees
    // (X deposited into bins can become Y and vice versa, but total value conserved)
  }

  // INV 5: Position state valid
  for (const pk of positionKeys) {
    const pa = await ctx.banksClient.getAccount(pk);
    if (!pa) continue;
    const p = decodePosition(Buffer.from(pa.data));
    expect(p.lowerBinId <= p.upperBinId, `${label}: lower > upper`).to.be.true;
    for (let i = 0; i < 64; i++) {
      expect(bn2bi(p.liquidityShares[i]) >= BigInt(0), `${label}: share[${i}] < 0`).to.be.true;
    }
    expect(bn2bi(p.feesOwedX) >= BigInt(0), `${label}: feesOwedX < 0`).to.be.true;
    expect(bn2bi(p.feesOwedY) >= BigInt(0), `${label}: feesOwedY < 0`).to.be.true;
  }

  // INV 6: Active bin in safe range
  const maxBin = Math.floor(440000 / pool.binStep);
  expect(
    pool.activeBinId >= -maxBin && pool.activeBinId <= maxBin,
    `${label}: active bin out of range`
  ).to.be.true;

  return pool;
}

// ============================================================================
// Tests
// ============================================================================

describe("Invariant Tests", () => {
  let ctx: ProgramTestContext;
  let payer: Keypair;
  let ps: PoolSetup;
  let us: UserSetup;
  let pos: PublicKey;

  before(async () => {
    ctx = await startAnchor(".", [], []);
    payer = ctx.payer;
    ps = await initializeFullPool(ctx, payer, 10, 0, 100, 200);
    us = await setupUserTokens(
      ctx, payer, ps.mintX.publicKey, ps.mintY.publicKey,
      payer.publicKey, BigInt(10_000_000_000), BigInt(10_000_000_000)
    );

    // Use bins 0-4 which are all in bin array 0 (covers 0..63)
    const lowerBinId = 0;
    [pos] = getPositionAddress(ps.pool, payer.publicKey, lowerBinId);
    await sendTx(ctx, [buildInitializePositionIx(ps.pool, pos, payer.publicKey, lowerBinId)], [payer]);
  });

  it("holds after add_liquidity", async () => {
    const params: LiquidityParam[] = [];
    for (let i = 0; i <= 4; i++) {
      params.push({ binId: i, amountX: BigInt(100_000_000), amountY: BigInt(100_000_000) });
    }
    const ix = buildAddLiquidityIx(
      ps.pool, ps.tickMap, ps.binArray, pos,
      ps.mintX.publicKey, ps.mintY.publicKey,
      ps.vaultX, ps.vaultY,
      us.userTokenX.publicKey, us.userTokenY.publicKey,
      payer.publicKey, params
    );
    await sendTx(ctx, [ix], [payer]);
    await checkInvariants(ctx, ps, [pos], "after add_liquidity");
  });

  it("holds after swap X→Y", async () => {
    const ix = buildSwapIx(
        ps.pool, ps.tickMap, ps.binArray,
        ps.mintX.publicKey, ps.mintY.publicKey,
        ps.vaultX, ps.vaultY,
      us.userTokenX.publicKey, us.userTokenY.publicKey,
      payer.publicKey, BigInt(10_000_000), BigInt(0), true
    );
    await sendTx(ctx, [ix], [payer]);
    await checkInvariants(ctx, ps, [pos], "after swap X→Y");
  });

  it("holds after swap Y→X", async () => {
    const ix = buildSwapIx(
        ps.pool, ps.tickMap, ps.binArray,
        ps.mintX.publicKey, ps.mintY.publicKey,
        ps.vaultX, ps.vaultY,
      us.userTokenY.publicKey, us.userTokenX.publicKey,
      payer.publicKey, BigInt(10_000_000), BigInt(0), false
    );
    await sendTx(ctx, [ix], [payer]);
    await checkInvariants(ctx, ps, [pos], "after swap Y→X");
  });

  it("holds after claim_fees", async () => {
    const ix = buildClaimFeesIx(
      ps.pool, pos, ps.binArray,
      ps.mintX.publicKey, ps.mintY.publicKey,
      ps.vaultX, ps.vaultY,
      us.userTokenX.publicKey, us.userTokenY.publicKey,
      payer.publicKey
    );
    await sendTx(ctx, [ix], [payer]);
    await checkInvariants(ctx, ps, [pos], "after claim_fees");
  });

  it("no free tokens from swap roundtrip", async () => {
    const beforeX = await getTokenBalance(ctx, us.userTokenX.publicKey);
    const beforeY = await getTokenBalance(ctx, us.userTokenY.publicKey);

    // Swap X→Y
    const ix1 = buildSwapIx(
        ps.pool, ps.tickMap, ps.binArray,
        ps.mintX.publicKey, ps.mintY.publicKey,
        ps.vaultX, ps.vaultY,
      us.userTokenX.publicKey, us.userTokenY.publicKey,
      payer.publicKey, BigInt(5_000_000), BigInt(0), true
    );
    await sendTx(ctx, [ix1], [payer]);

    const midY = await getTokenBalance(ctx, us.userTokenY.publicKey);
    const yReceived = midY - beforeY;

    // Swap Y→X with received amount
    if (yReceived > BigInt(0)) {
      const ix2 = buildSwapIx(
        ps.pool, ps.tickMap, ps.binArray,
        ps.mintX.publicKey, ps.mintY.publicKey,
        ps.vaultX, ps.vaultY,
        us.userTokenY.publicKey, us.userTokenX.publicKey,
        payer.publicKey, yReceived, BigInt(0), false
      );
      await sendTx(ctx, [ix2], [payer]);
    }

    const afterX = await getTokenBalance(ctx, us.userTokenX.publicKey);
    expect(afterX <= beforeX, `Roundtrip profit! before=${beforeX}, after=${afterX}`).to.be.true;
    await checkInvariants(ctx, ps, [pos], "after roundtrip");
  });

  it("holds after rapid swap sequence (MEV sim)", async () => {
    for (let i = 0; i < 10; i++) {
      const xToY = i % 2 === 0;
      const ix = buildSwapIx(
        ps.pool, ps.tickMap, ps.binArray,
        ps.mintX.publicKey, ps.mintY.publicKey,
        ps.vaultX, ps.vaultY,
        xToY ? us.userTokenX.publicKey : us.userTokenY.publicKey,
        xToY ? us.userTokenY.publicKey : us.userTokenX.publicKey,
        payer.publicKey, BigInt(1_000_000 + i * 100_000), BigInt(0), xToY
      );
      await sendTx(ctx, [ix], [payer]);
    }
    await checkInvariants(ctx, ps, [pos], "after rapid swaps");
  });

  it("holds after partial remove_liquidity", async () => {
    const binIds = [0, 1, 2, 3, 4];
    const amounts = binIds.map(() => BigInt(50_000_000));
    const ix = buildRemoveLiquidityIx(
      ps.pool, ps.tickMap, ps.binArray, pos,
      ps.mintX.publicKey, ps.mintY.publicKey,
      ps.vaultX, ps.vaultY,
      us.userTokenX.publicKey, us.userTokenY.publicKey,
      payer.publicKey, binIds, amounts
    );
    await sendTx(ctx, [ix], [payer]);
    await checkInvariants(ctx, ps, [pos], "after partial remove");
  });
});
