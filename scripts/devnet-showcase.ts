/**
 * Devnet Showcase: Create a pool with bell-curve liquidity, enable shifting,
 * and do a few swaps to generate trading activity.
 *
 * Outputs the pool address for use in the frontend.
 *
 * Usage: npx ts-node scripts/devnet-showcase.ts
 */
import {
  AnchorProvider,
  BN,
  Wallet,
} from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  createMint,
  createAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";

import { VelocityClient } from "../sdk/src/client";
import { getPoolAddress } from "../sdk/src/pda";
import { PROGRAM_ID } from "../sdk/src/constants";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const KEYPAIR_PATH =
  process.env.WALLET_KEYPAIR_PATH ||
  path.join(process.env.HOME || "~", ".config/solana/id.json");

const BIN_STEP = 10; // 0.10% per bin
const ACTIVE_BIN_ID = 32; // Centered in bin array 0 (bins 0-63)
const PROTOCOL_FEE_BPS = 10;
const LP_FEE_BPS = 30;
const DECIMALS = 6;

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

/** Gaussian bell curve for liquidity distribution. */
function gaussian(x: number, center: number, sigma: number): number {
  const d = x - center;
  return Math.exp(-(d * d) / (2 * sigma * sigma));
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log("=== Velocity AMM — Devnet Showcase Pool ===\n");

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

  if (balance < 0.5 * LAMPORTS_PER_SOL) {
    console.error("Need at least 0.5 SOL on devnet. Run: solana airdrop 2 --url devnet");
    process.exit(1);
  }

  // -------------------------------------------------------------------------
  // Step 1: Create token mints (simulating SOL/USDC-like pair)
  // -------------------------------------------------------------------------
  console.log("1. Creating token mints...");
  const mintX = await createMint(connection, payer, payer.publicKey, null, DECIMALS);
  const mintY = await createMint(connection, payer, payer.publicKey, null, DECIMALS);
  console.log(`   Mint X (base):  ${mintX.toBase58()}`);
  console.log(`   Mint Y (quote): ${mintY.toBase58()}\n`);

  // -------------------------------------------------------------------------
  // Step 2: Create ATAs and mint tokens
  // -------------------------------------------------------------------------
  console.log("2. Creating token accounts & minting...");
  const userAtaX = await createAssociatedTokenAccount(connection, payer, mintX, payer.publicKey);
  const userAtaY = await createAssociatedTokenAccount(connection, payer, mintY, payer.publicKey);

  const MINT_AMOUNT = 10_000_000 * Math.pow(10, DECIMALS); // 10M tokens
  await mintTo(connection, payer, mintX, userAtaX, payer, MINT_AMOUNT);
  await mintTo(connection, payer, mintY, userAtaY, payer, MINT_AMOUNT);
  console.log(`   Minted 10,000,000 of each token\n`);

  // -------------------------------------------------------------------------
  // Step 3: Initialize pool (5-step process)
  // -------------------------------------------------------------------------
  console.log("3. Creating pool (5-step init)...");

  const tx1 = await client.initializePool(mintX, mintY, BIN_STEP, ACTIVE_BIN_ID, PROTOCOL_FEE_BPS, LP_FEE_BPS);
  console.log(`   initialize_pool: ${tx1}`);

  const [pool] = getPoolAddress(mintX, mintY, BIN_STEP, PROGRAM_ID);
  console.log(`   Pool: ${pool.toBase58()}`);

  const tx2 = await client.initializeTickMap(pool);
  console.log(`   initialize_tick_map: ${tx2}`);

  const tx3 = await client.initializeVaults(pool, mintX, mintY);
  console.log(`   initialize_vaults: ${tx3}`);

  const tx4 = await client.initializeBinArray(pool, 0);
  console.log(`   initialize_bin_array: ${tx4}`);

  const tx5 = await client.initializePosition(pool, 0);
  console.log(`   initialize_position: ${tx5}\n`);

  // -------------------------------------------------------------------------
  // Step 4: Add bell-curve liquidity across bins 5-59
  // -------------------------------------------------------------------------
  console.log("4. Adding bell-curve liquidity across bins...");

  const liquidityParams: Array<{ binId: number; amountX: BN; amountY: BN }> = [];
  const sigma = 10;
  const peakAmount = 200_000 * Math.pow(10, DECIMALS); // 200K tokens at peak

  for (let binId = 5; binId <= 59; binId++) {
    const weight = gaussian(binId, ACTIVE_BIN_ID, sigma);
    const amount = Math.round(peakAmount * weight);

    if (amount < 1000) continue; // Skip near-zero bins

    let amountX: number;
    let amountY: number;

    if (binId < ACTIVE_BIN_ID) {
      // Below active: mostly quote (Y)
      amountX = Math.round(amount * 0.2);
      amountY = Math.round(amount * 0.8);
    } else if (binId > ACTIVE_BIN_ID) {
      // Above active: mostly base (X)
      amountX = Math.round(amount * 0.8);
      amountY = Math.round(amount * 0.2);
    } else {
      // Active bin: balanced
      amountX = Math.round(amount * 0.5);
      amountY = Math.round(amount * 0.5);
    }

    liquidityParams.push({
      binId,
      amountX: new BN(amountX),
      amountY: new BN(amountY),
    });
  }

  console.log(`   Adding liquidity to ${liquidityParams.length} bins (batched)...`);

  // Batch into groups of 10 to fit within Solana tx size limits
  const BATCH_SIZE = 10;
  for (let i = 0; i < liquidityParams.length; i += BATCH_SIZE) {
    const batch = liquidityParams.slice(i, i + BATCH_SIZE);
    const batchTx = await client.addLiquidity(
      pool,
      0, // binArrayIndex
      batch,
      0, // positionLowerBinId
      userAtaX,
      userAtaY
    );
    console.log(`   add_liquidity batch ${Math.floor(i / BATCH_SIZE) + 1}: ${batchTx}`);
    await sleep(500);
  }
  console.log(`   All liquidity added.\n`);

  // -------------------------------------------------------------------------
  // Step 5: Configure shifting
  // -------------------------------------------------------------------------
  console.log("5. Enabling bin shifting...");

  const tx7 = await client.configureShift(
    pool,
    1,       // shift_enabled = true
    3,       // shift_default_mode = both
    4,       // max_shift_bins per crossing
    new BN(0) // no cooldown
  );
  console.log(`   configure_shift: ${tx7}`);

  const tx8 = await client.setShiftMode(pool, 0, 3); // position mode = both
  console.log(`   set_shift_mode: ${tx8}\n`);

  // -------------------------------------------------------------------------
  // Step 6: Execute a few swaps to generate activity & fees
  // -------------------------------------------------------------------------
  console.log("6. Executing swaps to generate trading activity...");

  // Swap 1: X -> Y (50K tokens)
  const swap1 = await client.swap(
    pool, 0,
    new BN(50_000 * Math.pow(10, DECIMALS)),
    new BN(0), true,
    userAtaX, userAtaY
  );
  console.log(`   swap X->Y: ${swap1}`);
  await sleep(1000);

  // Swap 2: Y -> X (30K tokens)
  const swap2 = await client.swap(
    pool, 0,
    new BN(30_000 * Math.pow(10, DECIMALS)),
    new BN(0), false,
    userAtaY, userAtaX
  );
  console.log(`   swap Y->X: ${swap2}`);
  await sleep(1000);

  // Swap 3: X -> Y (20K tokens)
  const swap3 = await client.swap(
    pool, 0,
    new BN(20_000 * Math.pow(10, DECIMALS)),
    new BN(0), true,
    userAtaX, userAtaY
  );
  console.log(`   swap X->Y: ${swap3}\n`);

  // -------------------------------------------------------------------------
  // Step 7: Verify final state
  // -------------------------------------------------------------------------
  console.log("7. Verifying final pool state...");
  const poolState = await client.fetchPool(pool);
  console.log(`   Active bin: ${poolState.activeBinId}`);
  console.log(`   Total liquidity X: ${poolState.totalLiquidityX.toString()}`);
  console.log(`   Total liquidity Y: ${poolState.totalLiquidityY.toString()}`);
  console.log(`   Protocol fees X: ${poolState.protocolFeesX.toString()}`);
  console.log(`   Protocol fees Y: ${poolState.protocolFeesY.toString()}`);
  console.log(`   Shift enabled: ${poolState.shiftEnabled}`);
  console.log(`   Shift mode: ${poolState.shiftDefaultMode}`);

  const finalBalance = await connection.getBalance(payer.publicKey);
  console.log(`\n   SOL spent: ${((balance - finalBalance) / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
  console.log(`   Remaining: ${(finalBalance / LAMPORTS_PER_SOL).toFixed(4)} SOL`);

  // -------------------------------------------------------------------------
  // Output
  // -------------------------------------------------------------------------
  console.log("\n========================================");
  console.log(`POOL_ADDRESS=${pool.toBase58()}`);
  console.log("========================================");
  console.log(`\nTo use in frontend, update app/.env.local:`);
  console.log(`  NEXT_PUBLIC_DEMO_POOL_ADDRESS=${pool.toBase58()}`);
  console.log(`\nExplorer: https://explorer.solana.com/address/${pool.toBase58()}?cluster=devnet`);

  // Write to env file
  const envPath = path.join(__dirname, "..", "app", ".env.local");
  let envContent = "";
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, "utf-8");
  }
  if (envContent.includes("NEXT_PUBLIC_DEMO_POOL_ADDRESS")) {
    envContent = envContent.replace(
      /NEXT_PUBLIC_DEMO_POOL_ADDRESS=.*/,
      `NEXT_PUBLIC_DEMO_POOL_ADDRESS=${pool.toBase58()}`
    );
  } else {
    envContent += `\nNEXT_PUBLIC_DEMO_POOL_ADDRESS=${pool.toBase58()}\n`;
  }
  fs.writeFileSync(envPath, envContent);
  console.log(`\nWrote pool address to ${envPath}`);
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
