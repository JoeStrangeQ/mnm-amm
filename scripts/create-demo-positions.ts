/**
 * Create additional demo positions with different shift modes to showcase
 * the Position Manager page.
 *
 * Existing position at lowerBinId=0 (mode=Both) will be changed to Static.
 * New positions:
 *   - lowerBinId=-64 (bin array -1): mode=Right (follow uptrend)
 *   - lowerBinId=64  (bin array 1):  mode=Left  (follow downtrend)
 *   - lowerBinId=0:  mode=Static (changed from Both)
 *   then create a new position concept by using a different lower bin offset
 *
 * Usage: npx ts-node scripts/create-demo-positions.ts
 */
import {
  AnchorProvider,
  BN,
  Wallet,
} from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  PublicKey,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  getAssociatedTokenAddress,
} from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";

import { VelocityClient } from "../sdk/src/client";
import { getPoolAddress } from "../sdk/src/pda";
import { PROGRAM_ID } from "../sdk/src/constants";

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const KEYPAIR_PATH =
  process.env.WALLET_KEYPAIR_PATH ||
  path.join(process.env.HOME || "~", ".config/solana/id.json");
const POOL_ADDRESS = "84AsY4UJZEntFKdY176X2ogG71u8aDutbBGjQP3cCuBQ";
const DECIMALS = 6;

function loadKeypair(): Keypair {
  const raw = JSON.parse(fs.readFileSync(KEYPAIR_PATH, "utf-8"));
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function gaussian(x: number, center: number, sigma: number): number {
  const d = x - center;
  return Math.exp(-(d * d) / (2 * sigma * sigma));
}

async function main() {
  console.log("=== Creating Demo Positions with Different Shift Modes ===\n");

  const connection = new Connection(RPC_URL, "confirmed");
  const payer = loadKeypair();
  const wallet = new Wallet(payer);
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });

  const client = new VelocityClient(provider);
  const pool = new PublicKey(POOL_ADDRESS);

  const balance = await connection.getBalance(payer.publicKey);
  console.log(`Wallet: ${payer.publicKey.toBase58()}`);
  console.log(`Balance: ${(balance / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
  console.log(`Pool: ${pool.toBase58()}\n`);

  // Fetch pool state to get mints
  const poolState = await client.fetchPool(pool);
  const mintX = poolState.tokenMintX;
  const mintY = poolState.tokenMintY;
  console.log(`Active bin: ${poolState.activeBinId}`);

  // Get user ATAs
  const userAtaX = await getAssociatedTokenAddress(mintX, payer.publicKey);
  const userAtaY = await getAssociatedTokenAddress(mintY, payer.publicKey);

  // ── Step 1: Change existing position (lowerBinId=0) from Both→Static ──
  console.log("\n1. Changing existing position (lowerBinId=0) to Static mode...");
  try {
    const tx1 = await client.setShiftMode(pool, 0, 0); // mode=0 (Static)
    console.log(`   set_shift_mode(0, Static): ${tx1}`);
  } catch (err: any) {
    console.log(`   Already static or error: ${err.message?.slice(0, 60)}`);
  }
  await sleep(500);

  // ── Step 2: Initialize bin array -1 (bins -64 to -1) ──
  console.log("\n2. Initializing bin array index=-1...");
  try {
    const tx2 = await client.initializeBinArray(pool, -1);
    console.log(`   initialize_bin_array(-1): ${tx2}`);
  } catch (err: any) {
    console.log(`   Already exists or error: ${err.message?.slice(0, 60)}`);
  }
  await sleep(500);

  // ── Step 3: Create position at lowerBinId=-64 ──
  console.log("\n3. Creating position at lowerBinId=-64...");
  try {
    const tx3 = await client.initializePosition(pool, -64);
    console.log(`   initialize_position(-64): ${tx3}`);
  } catch (err: any) {
    console.log(`   Already exists or error: ${err.message?.slice(0, 60)}`);
  }
  await sleep(500);

  // ── Step 4: Add liquidity to position at lowerBinId=-64 ──
  console.log("\n4. Adding liquidity to position at lowerBinId=-64...");
  const peakAmount = 50_000 * Math.pow(10, DECIMALS);
  const sigma = 8;

  // Add liquidity to bins near the low end of array -1 (bins -30 to -1)
  const paramsNeg: Array<{ binId: number; amountX: BN; amountY: BN }> = [];
  for (let binId = -30; binId <= -1; binId++) {
    const weight = gaussian(binId, -15, sigma);
    const amount = Math.round(peakAmount * weight);
    if (amount < 1000) continue;
    paramsNeg.push({
      binId,
      amountX: new BN(Math.round(amount * 0.3)),
      amountY: new BN(Math.round(amount * 0.7)),
    });
  }

  const BATCH_SIZE = 10;
  for (let i = 0; i < paramsNeg.length; i += BATCH_SIZE) {
    const batch = paramsNeg.slice(i, i + BATCH_SIZE);
    const batchTx = await client.addLiquidity(
      pool, -1, batch, -64, userAtaX, userAtaY
    );
    console.log(`   add_liquidity batch ${Math.floor(i / BATCH_SIZE) + 1}: ${batchTx}`);
    await sleep(500);
  }

  // Set shift mode to Right (1) — follow uptrends
  console.log("   Setting shift mode to Right...");
  const tx4 = await client.setShiftMode(pool, -64, 1);
  console.log(`   set_shift_mode(-64, Right): ${tx4}`);
  await sleep(500);

  // ── Step 5: Initialize bin array 1 (bins 64 to 127) ──
  console.log("\n5. Initializing bin array index=1...");
  try {
    const tx5 = await client.initializeBinArray(pool, 1);
    console.log(`   initialize_bin_array(1): ${tx5}`);
  } catch (err: any) {
    console.log(`   Already exists or error: ${err.message?.slice(0, 60)}`);
  }
  await sleep(500);

  // ── Step 6: Create position at lowerBinId=64 ──
  console.log("\n6. Creating position at lowerBinId=64...");
  try {
    const tx6 = await client.initializePosition(pool, 64);
    console.log(`   initialize_position(64): ${tx6}`);
  } catch (err: any) {
    console.log(`   Already exists or error: ${err.message?.slice(0, 60)}`);
  }
  await sleep(500);

  // ── Step 7: Add liquidity to position at lowerBinId=64 ──
  console.log("\n7. Adding liquidity to position at lowerBinId=64...");
  const paramsPos: Array<{ binId: number; amountX: BN; amountY: BN }> = [];
  for (let binId = 64; binId <= 94; binId++) {
    const weight = gaussian(binId, 79, sigma);
    const amount = Math.round(peakAmount * weight);
    if (amount < 1000) continue;
    paramsPos.push({
      binId,
      amountX: new BN(Math.round(amount * 0.7)),
      amountY: new BN(Math.round(amount * 0.3)),
    });
  }

  for (let i = 0; i < paramsPos.length; i += BATCH_SIZE) {
    const batch = paramsPos.slice(i, i + BATCH_SIZE);
    const batchTx = await client.addLiquidity(
      pool, 1, batch, 64, userAtaX, userAtaY
    );
    console.log(`   add_liquidity batch ${Math.floor(i / BATCH_SIZE) + 1}: ${batchTx}`);
    await sleep(500);
  }

  // Set shift mode to Left (2) — follow downtrends
  console.log("   Setting shift mode to Left...");
  const tx7 = await client.setShiftMode(pool, 64, 2);
  console.log(`   set_shift_mode(64, Left): ${tx7}`);
  await sleep(500);

  // ── Summary ──
  console.log("\n========================================");
  console.log("Position Summary:");
  console.log("  Position 1: lowerBinId=0,   shift=Static (0)  — main pool range");
  console.log("  Position 2: lowerBinId=-64, shift=Right  (1)  — follow uptrends");
  console.log("  Position 3: lowerBinId=64,  shift=Left   (2)  — follow downtrends");
  console.log("  Pool default shift mode: Both (3)");
  console.log("========================================");

  const finalBalance = await connection.getBalance(payer.publicKey);
  console.log(`\nSOL spent: ${((balance - finalBalance) / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
  console.log(`Remaining: ${(finalBalance / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
