/**
 * Devnet end-to-end test for on-chain bin shifting.
 *
 * Steps:
 *   1. Create two SPL token mints (X and Y)
 *   2. Create pool (5-step: pool + tick map + vaults + bin array + position)
 *   3. Mint tokens to user ATAs
 *   4. Add liquidity to bins 0 and 1
 *   5. Configure shift on pool (enable shifting, mode=both)
 *   6. Set position shift_mode=3 (both)
 *   7. Swap Y->X to exhaust bin 0, triggering bin crossing
 *   8. Verify active bin moved to 1 and shift_liquidity migrated
 *
 * Usage:
 *   npx ts-node scripts/test-shift-devnet.ts
 */

import {
  Connection,
  Keypair,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  createMint,
  createAssociatedTokenAccount,
  mintTo,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { AnchorProvider, BN, Wallet } from "@coral-xyz/anchor";
import * as fs from "fs";
import * as path from "path";

import { VelocityClient } from "../sdk/src/client";
import {
  getPoolAddress,
  getTickMapAddress,
  getVaultAddress,
  getBinArrayAddress,
  getPositionAddress,
} from "../sdk/src/pda";
import { PROGRAM_ID } from "../sdk/src/constants";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const KEYPAIR_PATH =
  process.env.WALLET_KEYPAIR_PATH ||
  path.join(process.env.HOME || "~", ".config/solana/id.json");

const BIN_STEP = 10; // 0.10%
const ACTIVE_BIN_ID = 0;
const PROTOCOL_FEE_BPS = 10;
const LP_FEE_BPS = 30;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function loadKeypair(): Keypair {
  const raw = JSON.parse(fs.readFileSync(KEYPAIR_PATH, "utf-8"));
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log("=== Velocity AMM — Devnet Shift Test ===\n");

  const connection = new Connection(RPC_URL, "confirmed");
  const payer = loadKeypair();
  const wallet = new Wallet(payer);
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });

  const client = new VelocityClient(provider);

  const balance = await connection.getBalance(payer.publicKey);
  console.log(`Wallet: ${payer.publicKey.toBase58()}`);
  console.log(`Balance: ${(balance / LAMPORTS_PER_SOL).toFixed(4)} SOL\n`);

  // -------------------------------------------------------------------------
  // Step 1: Create token mints
  // -------------------------------------------------------------------------
  console.log("1. Creating token mints...");
  const mintX = await createMint(
    connection,
    payer,
    payer.publicKey,
    null,
    6 // 6 decimals
  );
  const mintY = await createMint(
    connection,
    payer,
    payer.publicKey,
    null,
    6
  );
  console.log(`   Mint X: ${mintX.toBase58()}`);
  console.log(`   Mint Y: ${mintY.toBase58()}\n`);

  // -------------------------------------------------------------------------
  // Step 2: Create pool (5-step process)
  // -------------------------------------------------------------------------
  console.log("2. Creating pool...");

  // Step 2a: initialize_pool
  const poolTx = await client.initializePool(
    mintX,
    mintY,
    BIN_STEP,
    ACTIVE_BIN_ID,
    PROTOCOL_FEE_BPS,
    LP_FEE_BPS
  );
  console.log(`   initialize_pool: ${poolTx}`);

  const [pool] = getPoolAddress(mintX, mintY, BIN_STEP, PROGRAM_ID);
  console.log(`   Pool: ${pool.toBase58()}`);

  // Step 2b: initialize_tick_map
  const tmTx = await client.initializeTickMap(pool);
  console.log(`   initialize_tick_map: ${tmTx}`);

  // Step 2c: initialize_vaults
  const vTx = await client.initializeVaults(pool, mintX, mintY);
  console.log(`   initialize_vaults: ${vTx}`);

  // Step 2d: initialize_bin_array (index=0)
  const baTx = await client.initializeBinArray(pool, 0);
  console.log(`   initialize_bin_array: ${baTx}`);

  // Step 2e: initialize_position (lower_bin_id=0)
  const posTx = await client.initializePosition(pool, 0);
  console.log(`   initialize_position: ${posTx}\n`);

  // -------------------------------------------------------------------------
  // Step 3: Create ATAs and mint tokens
  // -------------------------------------------------------------------------
  console.log("3. Creating ATAs and minting tokens...");
  const userAtaX = await createAssociatedTokenAccount(
    connection,
    payer,
    mintX,
    payer.publicKey
  );
  const userAtaY = await createAssociatedTokenAccount(
    connection,
    payer,
    mintY,
    payer.publicKey
  );

  const MINT_AMOUNT = 100_000_000; // 100 tokens (6 decimals)
  await mintTo(connection, payer, mintX, userAtaX, payer, MINT_AMOUNT);
  await mintTo(connection, payer, mintY, userAtaY, payer, MINT_AMOUNT);
  console.log(`   Minted ${MINT_AMOUNT} X and Y to user ATAs\n`);

  // -------------------------------------------------------------------------
  // Step 4: Add liquidity to bins 0 and 1
  // -------------------------------------------------------------------------
  console.log("4. Adding liquidity...");
  // Bin 0: small X (will be exhausted by swap), bin 1: more X
  const addTx = await client.addLiquidity(
    pool,
    0, // binArrayIndex
    [
      { binId: 0, amountX: new BN(1000), amountY: new BN(0) },
      { binId: 1, amountX: new BN(1_000_000), amountY: new BN(0) },
    ],
    0, // positionLowerBinId
    userAtaX,
    userAtaY
  );
  console.log(`   add_liquidity: ${addTx}`);

  // Verify pool state
  let poolState = await client.fetchPool(pool);
  console.log(`   Active bin: ${poolState.activeBinId}`);
  console.log(
    `   Total liquidity: X=${poolState.totalLiquidityX.toString()}, Y=${poolState.totalLiquidityY.toString()}\n`
  );

  // -------------------------------------------------------------------------
  // Step 5: Configure shift on pool
  // -------------------------------------------------------------------------
  console.log("5. Configuring shift on pool...");
  const cfgTx = await client.configureShift(
    pool,
    1, // shift_enabled = true
    3, // shift_default_mode = both
    4, // max_shift_bins
    new BN(0) // no cooldown
  );
  console.log(`   configure_shift: ${cfgTx}`);

  poolState = await client.fetchPool(pool);
  console.log(`   shift_enabled: ${poolState.shiftEnabled}`);
  console.log(`   shift_default_mode: ${poolState.shiftDefaultMode}`);
  console.log(`   max_shift_bins: ${poolState.maxShiftBins}\n`);

  // -------------------------------------------------------------------------
  // Step 6: Set position shift_mode = 3 (both)
  // -------------------------------------------------------------------------
  console.log("6. Setting position shift_mode=3 (both)...");
  const smTx = await client.setShiftMode(pool, 0, 3);
  console.log(`   set_shift_mode: ${smTx}`);

  const [posAddr] = getPositionAddress(pool, payer.publicKey, 0, PROGRAM_ID);
  const pos = await client.fetchPosition(posAddr);
  console.log(`   Position shift_mode: ${pos.shiftMode}`);

  // Check shift_liquidity in bins before swap
  const binArrayPre = await client.fetchBinArrayByIndex(pool, 0);
  console.log(
    `   Bin 0 shift_liq: X=${binArrayPre.bins[0].shiftLiquidityX.toString()}, Y=${binArrayPre.bins[0].shiftLiquidityY.toString()}`
  );
  console.log(
    `   Bin 1 shift_liq: X=${binArrayPre.bins[1].shiftLiquidityX.toString()}, Y=${binArrayPre.bins[1].shiftLiquidityY.toString()}\n`
  );

  // -------------------------------------------------------------------------
  // Step 7: Swap Y->X to exhaust bin 0 and trigger bin crossing
  // -------------------------------------------------------------------------
  console.log("7. Swapping Y->X to trigger bin crossing...");
  // Bin 0 has 1000 X. At bin_step=10 (0.10%), price ~1.0.
  // Swapping ~5000 Y should exhaust bin 0's X and cross to bin 1.
  const swapTx = await client.swap(
    pool,
    0, // binArrayIndex
    new BN(5000), // amount_in (Y)
    new BN(0), // min_amount_out
    false, // swap_x_to_y = false => Y->X
    userAtaY, // user_token_in
    userAtaX // user_token_out
  );
  console.log(`   swap: ${swapTx}`);

  // -------------------------------------------------------------------------
  // Step 8: Verify results
  // -------------------------------------------------------------------------
  console.log("\n8. Verifying results...");
  poolState = await client.fetchPool(pool);
  console.log(`   Active bin: ${poolState.activeBinId} (expected: 1)`);

  const binArrayPost = await client.fetchBinArrayByIndex(pool, 0);
  console.log(
    `   Bin 0: liq_x=${binArrayPost.bins[0].liquidityX.toString()}, liq_y=${binArrayPost.bins[0].liquidityY.toString()}`
  );
  console.log(
    `   Bin 0: shift_x=${binArrayPost.bins[0].shiftLiquidityX.toString()}, shift_y=${binArrayPost.bins[0].shiftLiquidityY.toString()}`
  );
  console.log(
    `   Bin 1: liq_x=${binArrayPost.bins[1].liquidityX.toString()}, liq_y=${binArrayPost.bins[1].liquidityY.toString()}`
  );
  console.log(
    `   Bin 1: shift_x=${binArrayPost.bins[1].shiftLiquidityX.toString()}, shift_y=${binArrayPost.bins[1].shiftLiquidityY.toString()}`
  );

  // Validate shift happened
  const bin0ShiftX = binArrayPost.bins[0].shiftLiquidityX.toNumber();
  const bin1ShiftX = binArrayPost.bins[1].shiftLiquidityX.toNumber();
  const binCrossed = poolState.activeBinId === 1;
  const shiftMoved = bin0ShiftX === 0;

  console.log(`\n   Bin crossing: ${binCrossed ? "YES" : "NO"}`);
  console.log(
    `   Shift liquidity migrated: ${shiftMoved ? "YES" : "NO"}`
  );

  if (binCrossed && shiftMoved) {
    console.log(
      "\n   ON-CHAIN BIN SHIFTING VERIFIED ON DEVNET!"
    );
  } else {
    console.log("\n   WARNING: Shift test did not fully pass. Check results above.");
  }

  const finalBalance = await connection.getBalance(payer.publicKey);
  console.log(
    `\n   SOL spent: ${((balance - finalBalance) / LAMPORTS_PER_SOL).toFixed(4)} SOL`
  );
  console.log(
    `   Remaining: ${(finalBalance / LAMPORTS_PER_SOL).toFixed(4)} SOL`
  );
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
