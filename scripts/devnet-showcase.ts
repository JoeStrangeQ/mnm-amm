/**
 * Devnet Showcase: Create 4 pools showcasing all shift modes.
 *
 * Pool 1: binStep=1  (Stable)   — Static   (no shifting)
 * Pool 2: binStep=10 (Narrow)   — Right →  (follows uptrend)
 * Pool 3: binStep=50 (Standard) — Left ←   (follows downtrend)
 * Pool 4: binStep=100 (Wide)    — Both ↔   (fully adaptive)
 *
 * All pools share the same token pair (MNX/MNY) — different binStep = unique PDAs.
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

import { MnmClient } from "../sdk/src/client";
import { getPoolAddress } from "../sdk/src/pda";
import { PROGRAM_ID } from "../sdk/src/constants";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const KEYPAIR_PATH =
  process.env.WALLET_KEYPAIR_PATH ||
  path.join(process.env.HOME || "~", ".config/solana/id.json");

const ACTIVE_BIN_ID = 32; // Centered in bin array 0 (bins 0-63)
const DECIMALS = 6;

/** Pool configurations — one per shift mode. */
const POOLS = [
  {
    binStep: 1,
    label: "Stable",
    shiftMode: 0,
    shiftLabel: "Static",
    protocolFeeBps: 1,
    lpFeeBps: 1,
  },
  {
    binStep: 10,
    label: "Narrow",
    shiftMode: 1,
    shiftLabel: "Right →",
    protocolFeeBps: 5,
    lpFeeBps: 10,
  },
  {
    binStep: 50,
    label: "Standard",
    shiftMode: 2,
    shiftLabel: "← Left",
    protocolFeeBps: 10,
    lpFeeBps: 30,
  },
  {
    binStep: 100,
    label: "Wide",
    shiftMode: 3,
    shiftLabel: "↔ Both",
    protocolFeeBps: 20,
    lpFeeBps: 50,
  },
];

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
  console.log("=== MnM AMM — Devnet Showcase (4 Pools × 4 Shift Modes) ===\n");

  const connection = new Connection(RPC_URL, "confirmed");
  const payer = loadKeypair();
  const wallet = new Wallet(payer);
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });

  const client = new MnmClient(provider);

  const balance = await connection.getBalance(payer.publicKey);
  console.log(`Wallet: ${payer.publicKey.toBase58()}`);
  console.log(`Balance: ${(balance / LAMPORTS_PER_SOL).toFixed(4)} SOL\n`);

  if (balance < 2 * LAMPORTS_PER_SOL) {
    console.error("Need at least 2 SOL on devnet. Run: solana airdrop 2 --url devnet");
    process.exit(1);
  }

  // -------------------------------------------------------------------------
  // Step 1: Create token mints
  // -------------------------------------------------------------------------
  console.log("1. Creating token mints...");
  const mintX = await createMint(connection, payer, payer.publicKey, null, DECIMALS);
  const mintY = await createMint(connection, payer, payer.publicKey, null, DECIMALS);
  console.log(`   Mint X (MNX): ${mintX.toBase58()}`);
  console.log(`   Mint Y (MNY): ${mintY.toBase58()}\n`);

  // -------------------------------------------------------------------------
  // Step 2: Create ATAs and mint tokens
  // -------------------------------------------------------------------------
  console.log("2. Creating token accounts & minting...");
  const userAtaX = await createAssociatedTokenAccount(connection, payer, mintX, payer.publicKey);
  const userAtaY = await createAssociatedTokenAccount(connection, payer, mintY, payer.publicKey);

  const MINT_AMOUNT = 40_000_000 * Math.pow(10, DECIMALS); // 40M each (10M per pool)
  await mintTo(connection, payer, mintX, userAtaX, payer, MINT_AMOUNT);
  await mintTo(connection, payer, mintY, userAtaY, payer, MINT_AMOUNT);
  console.log(`   Minted 40,000,000 of each token\n`);

  // -------------------------------------------------------------------------
  // Step 3: Create all 4 pools
  // -------------------------------------------------------------------------
  const poolAddresses: string[] = [];

  for (let i = 0; i < POOLS.length; i++) {
    const cfg = POOLS[i];
    console.log(`\n${"─".repeat(60)}`);
    console.log(`Pool ${i + 1}/4: ${cfg.label} (binStep=${cfg.binStep}) — Shift: ${cfg.shiftLabel}`);
    console.log(`${"─".repeat(60)}`);

    // 3a: Initialize pool (5-step)
    console.log("   Creating pool (5-step init)...");
    const tx1 = await client.initializePool(mintX, mintY, cfg.binStep, ACTIVE_BIN_ID, cfg.protocolFeeBps, cfg.lpFeeBps);
    console.log(`   initialize_pool: ${tx1}`);

    const [pool] = getPoolAddress(mintX, mintY, cfg.binStep, PROGRAM_ID);
    console.log(`   Pool: ${pool.toBase58()}`);
    poolAddresses.push(pool.toBase58());

    const tx2 = await client.initializeTickMap(pool);
    console.log(`   initialize_tick_map: ${tx2}`);

    const tx3 = await client.initializeVaults(pool, mintX, mintY);
    console.log(`   initialize_vaults: ${tx3}`);

    const tx4 = await client.initializeBinArray(pool, 0);
    console.log(`   initialize_bin_array: ${tx4}`);

    const tx5 = await client.initializePosition(pool, 0);
    console.log(`   initialize_position: ${tx5}`);

    // 3b: Add bell-curve liquidity
    console.log("   Adding bell-curve liquidity...");
    const liquidityParams: Array<{ binId: number; amountX: BN; amountY: BN }> = [];
    const sigma = 10;
    const peakAmount = 200_000 * Math.pow(10, DECIMALS);

    for (let binId = 5; binId <= 59; binId++) {
      const weight = gaussian(binId, ACTIVE_BIN_ID, sigma);
      const amount = Math.round(peakAmount * weight);
      if (amount < 1000) continue;

      let amountX: number;
      let amountY: number;

      if (binId < ACTIVE_BIN_ID) {
        amountX = Math.round(amount * 0.2);
        amountY = Math.round(amount * 0.8);
      } else if (binId > ACTIVE_BIN_ID) {
        amountX = Math.round(amount * 0.8);
        amountY = Math.round(amount * 0.2);
      } else {
        amountX = Math.round(amount * 0.5);
        amountY = Math.round(amount * 0.5);
      }

      liquidityParams.push({
        binId,
        amountX: new BN(amountX),
        amountY: new BN(amountY),
      });
    }

    const BATCH_SIZE = 10;
    for (let j = 0; j < liquidityParams.length; j += BATCH_SIZE) {
      const batch = liquidityParams.slice(j, j + BATCH_SIZE);
      const batchTx = await client.addLiquidity(
        pool, 0, batch, 0, userAtaX, userAtaY
      );
      console.log(`   add_liquidity batch ${Math.floor(j / BATCH_SIZE) + 1}: ${batchTx}`);
      await sleep(500);
    }

    // 3c: Configure shifting
    if (cfg.shiftMode !== 0) {
      console.log(`   Enabling shift mode: ${cfg.shiftLabel}...`);
      const txShift1 = await client.configureShift(
        pool,
        1,               // shift_enabled = true
        cfg.shiftMode,   // shift_default_mode
        4,               // max_shift_bins per crossing
        new BN(0)        // no cooldown
      );
      console.log(`   configure_shift: ${txShift1}`);

      const txShift2 = await client.setShiftMode(pool, 0, cfg.shiftMode);
      console.log(`   set_shift_mode: ${txShift2}`);
    } else {
      console.log("   Shift mode: Static (no shifting configured)");
    }

    // 3d: Execute swaps
    console.log("   Executing swaps...");
    const swapAmount1 = 50_000 * Math.pow(10, DECIMALS);
    const swapAmount2 = 30_000 * Math.pow(10, DECIMALS);

    const swap1 = await client.swap(
      pool, 0,
      new BN(swapAmount1), new BN(0), true,
      userAtaX, userAtaY
    );
    console.log(`   swap X->Y (50K): ${swap1}`);
    await sleep(1000);

    const swap2 = await client.swap(
      pool, 0,
      new BN(swapAmount2), new BN(0), false,
      userAtaY, userAtaX
    );
    console.log(`   swap Y->X (30K): ${swap2}`);
    await sleep(1000);

    // 3e: Verify
    const poolState = await client.fetchPool(pool);
    console.log(`   Active bin: ${poolState.activeBinId}`);
    console.log(`   Shift enabled: ${poolState.shiftEnabled}`);
    console.log(`   Shift mode: ${poolState.shiftDefaultMode}`);
  }

  // -------------------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------------------
  const finalBalance = await connection.getBalance(payer.publicKey);

  console.log(`\n${"═".repeat(60)}`);
  console.log("SHOWCASE COMPLETE — 4 Pools Created");
  console.log(`${"═".repeat(60)}\n`);

  POOLS.forEach((cfg, i) => {
    console.log(`  ${cfg.label} (binStep=${cfg.binStep}) — ${cfg.shiftLabel}`);
    console.log(`    ${poolAddresses[i]}`);
    console.log(`    https://explorer.solana.com/address/${poolAddresses[i]}?cluster=devnet`);
  });

  console.log(`\n  SOL spent: ${((balance - finalBalance) / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
  console.log(`  Remaining: ${(finalBalance / LAMPORTS_PER_SOL).toFixed(4)} SOL`);

  // -------------------------------------------------------------------------
  // Write to .env.local
  // -------------------------------------------------------------------------
  const envPath = path.join(__dirname, "..", "app", ".env.local");
  let envContent = "";
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, "utf-8");
  }

  // DEMO_POOL_ADDRESS — first pool (Stable/Static)
  const demoLine = `NEXT_PUBLIC_DEMO_POOL_ADDRESS=${poolAddresses[0]}`;
  if (envContent.includes("NEXT_PUBLIC_DEMO_POOL_ADDRESS")) {
    envContent = envContent.replace(/NEXT_PUBLIC_DEMO_POOL_ADDRESS=.*/, demoLine);
  } else {
    envContent += `\n${demoLine}`;
  }

  // SEED_POOLS — all 4 pools
  const seedLine = `NEXT_PUBLIC_SEED_POOLS=${poolAddresses.join(",")}`;
  if (envContent.includes("NEXT_PUBLIC_SEED_POOLS")) {
    envContent = envContent.replace(/NEXT_PUBLIC_SEED_POOLS=.*/, seedLine);
  } else {
    envContent += `\n${seedLine}`;
  }

  // TOKEN_SYMBOLS — map mint addresses to display symbols
  const symbols: Record<string, string> = {};
  symbols[mintX.toBase58()] = "MNX";
  symbols[mintY.toBase58()] = "MNY";
  const symbolsLine = `NEXT_PUBLIC_TOKEN_SYMBOLS=${JSON.stringify(symbols)}`;
  if (envContent.includes("NEXT_PUBLIC_TOKEN_SYMBOLS")) {
    envContent = envContent.replace(/NEXT_PUBLIC_TOKEN_SYMBOLS=.*/, symbolsLine);
  } else {
    envContent += `\n${symbolsLine}`;
  }

  // Trim extra whitespace
  envContent = envContent.replace(/\n{3,}/g, "\n\n").trim() + "\n";
  fs.writeFileSync(envPath, envContent);

  console.log(`\nWrote to ${envPath}:`);
  console.log(`  ${demoLine}`);
  console.log(`  ${seedLine}`);
  console.log(`  ${symbolsLine}`);
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
