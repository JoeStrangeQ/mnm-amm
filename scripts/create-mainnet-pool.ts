/**
 * Create the initial SOL/USDC pool on Velocity AMM (mainnet).
 *
 * Usage:
 *   npx ts-node scripts/create-mainnet-pool.ts
 *   npx ts-node scripts/create-mainnet-pool.ts --dry-run
 *
 * Environment:
 *   RPC_URL              - Mainnet RPC endpoint (defaults to Triton)
 *   WALLET_KEYPAIR_PATH  - Path to deploy keypair (defaults to ~/.config/solana/id.json)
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
  PublicKey,
} from "@solana/web3.js";
import * as fs from "fs";
import * as path from "path";

import { VelocityClient } from "../sdk/src/client";
import { getPoolAddress } from "../sdk/src/pda";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const RPC_URL =
  process.env.RPC_URL ||
  "https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea";

const KEYPAIR_PATH =
  process.env.WALLET_KEYPAIR_PATH ||
  path.join(process.env.HOME || "~", ".config/solana/id.json");

// Mainnet token mints
const SOL_MINT = new PublicKey("So11111111111111111111111111111111111111112");
const USDC_MINT = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

// Pool parameters
const BIN_STEP = 10;          // 0.10% between bins
const ACTIVE_BIN_ID = 0;      // Starting active bin
const PROTOCOL_FEE_BPS = 5;   // 0.05% protocol fee
const LP_FEE_BPS = 25;        // 0.25% LP fee

// Shift configuration
const SHIFT_ENABLED = 1;
const SHIFT_DEFAULT_MODE = 3; // Both
const MAX_SHIFT_BINS = 4;
const SHIFT_COOLDOWN_SLOTS = new BN(0);

// Priority fee for mainnet
const TX_OPTIONS = {
  computeUnitLimit: 400_000,
  computeUnitPrice: 50_000, // 50k microlamports
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DRY_RUN = process.argv.includes("--dry-run");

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
  console.log("============================================");
  console.log("  Velocity AMM — Create Mainnet SOL/USDC Pool");
  console.log("============================================\n");

  if (DRY_RUN) {
    console.log("*** DRY RUN MODE — no transactions will be sent ***\n");
  }

  const connection = new Connection(RPC_URL, "confirmed");
  const payer = loadKeypair();
  const wallet = new Wallet(payer);
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });

  const client = new VelocityClient(provider);

  // Show wallet info
  const balance = await connection.getBalance(payer.publicKey);
  console.log(`Wallet:  ${payer.publicKey.toBase58()}`);
  console.log(`Balance: ${(balance / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
  console.log(`RPC:     ${RPC_URL.slice(0, 50)}...`);
  console.log("");

  // Derive pool address
  const [poolAddress] = getPoolAddress(SOL_MINT, USDC_MINT, BIN_STEP, client.programId);

  console.log("Pool parameters:");
  console.log(`  Token X (SOL):        ${SOL_MINT.toBase58()}`);
  console.log(`  Token Y (USDC):       ${USDC_MINT.toBase58()}`);
  console.log(`  Bin step:             ${BIN_STEP} bps (${BIN_STEP / 100}%)`);
  console.log(`  Active bin:           ${ACTIVE_BIN_ID}`);
  console.log(`  Protocol fee:         ${PROTOCOL_FEE_BPS} bps (${PROTOCOL_FEE_BPS / 100}%)`);
  console.log(`  LP fee:               ${LP_FEE_BPS} bps (${LP_FEE_BPS / 100}%)`);
  console.log(`  Total fee:            ${PROTOCOL_FEE_BPS + LP_FEE_BPS} bps (${(PROTOCOL_FEE_BPS + LP_FEE_BPS) / 100}%)`);
  console.log(`  Shift enabled:        ${SHIFT_ENABLED === 1 ? "Yes" : "No"}`);
  console.log(`  Shift default mode:   ${SHIFT_DEFAULT_MODE} (Both)`);
  console.log(`  Max shift bins:       ${MAX_SHIFT_BINS}`);
  console.log(`  Shift cooldown:       ${SHIFT_COOLDOWN_SLOTS.toString()} slots`);
  console.log(`  Derived pool address: ${poolAddress.toBase58()}`);
  console.log("");

  if (DRY_RUN) {
    console.log("Dry run complete. Exiting without sending transactions.");
    return;
  }

  // Step 1: Create pool (initializePool + tickMap + vaults + binArray)
  console.log("Step 1/2: Creating pool (initializePool + tickMap + vaults + binArray)...");
  const pool = await client.createPool(
    SOL_MINT,
    USDC_MINT,
    BIN_STEP,
    ACTIVE_BIN_ID,
    PROTOCOL_FEE_BPS,
    LP_FEE_BPS,
    0, // binArrayIndex = 0
    TX_OPTIONS,
  );
  console.log(`  Pool created: ${pool.toBase58()}`);
  await sleep(2000);

  // Step 2: Configure shift parameters
  console.log("Step 2/2: Configuring shift parameters...");
  const shiftTx = await client.configureShift(
    pool,
    SHIFT_ENABLED,
    SHIFT_DEFAULT_MODE,
    MAX_SHIFT_BINS,
    SHIFT_COOLDOWN_SLOTS,
    TX_OPTIONS,
  );
  console.log(`  configureShift tx: ${shiftTx}`);

  // Summary
  const finalBalance = await connection.getBalance(payer.publicKey);
  console.log("\n============================================");
  console.log("  Pool Created Successfully!");
  console.log("============================================");
  console.log(`  Pool address:   ${pool.toBase58()}`);
  console.log(`  SOL spent:      ${((balance - finalBalance) / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
  console.log(`  Balance left:   ${(finalBalance / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
  console.log("");
  console.log("Next steps:");
  console.log(`  1. Update .env.mainnet: NEXT_PUBLIC_DEMO_POOL_ADDRESS=${pool.toBase58()}`);
  console.log("  2. Add initial liquidity");
  console.log("  3. Verify on Solana Explorer");
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
