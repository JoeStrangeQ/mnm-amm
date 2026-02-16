/**
 * Devnet Realistic Pools: Create pools with known pairs and market-accurate prices.
 *
 * Pool 1: SOL/USDC  binStep=100 (1%)   activeBinId=440  → price ≈ $80
 * Pool 2: USDC/USDT binStep=1   (0.01%) activeBinId=0   → price ≈ $1.00
 * Pool 3: ETH/USDC  binStep=50  (0.5%) activeBinId=1543 → price ≈ $2,200
 *
 * Usage: npx ts-node scripts/devnet-realistic.ts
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
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";

import { MnmClient } from "../sdk/src/client";
import { getPoolAddress, binIdToBinArrayIndex } from "../sdk/src/pda";
import { PROGRAM_ID } from "../sdk/src/constants";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const KEYPAIR_PATH =
  process.env.WALLET_KEYPAIR_PATH ||
  path.join(process.env.HOME || "~", ".config/solana/id.json");

// User wallet to receive tokens for frontend testing
const USER_WALLET = process.env.USER_WALLET || "2CCtia1gzakSqQjF1APUbVPh4L3CW7XKCGjyVjgiNuzw";

const DECIMALS = 6;

/** Pool configs with realistic market prices */
const POOLS = [
  {
    label: "SOL / USDC",
    symbolX: "SOL",
    symbolY: "USDC",
    binStep: 100,        // 1% per bin
    activeBinId: 440,    // 1.01^440 ≈ $80
    protocolFeeBps: 5,
    lpFeeBps: 25,
    shiftMode: 3,        // Both
    shiftLabel: "Both",
  },
  {
    label: "USDC / USDT",
    symbolX: "USDC",
    symbolY: "USDT",
    binStep: 1,          // 0.01% per bin
    activeBinId: 0,      // 1.0001^0 = $1.00
    protocolFeeBps: 1,
    lpFeeBps: 4,
    shiftMode: 0,        // Static
    shiftLabel: "Static",
  },
  {
    label: "ETH / USDC",
    symbolX: "ETH",
    symbolY: "USDC",
    binStep: 50,         // 0.5% per bin
    activeBinId: 1543,   // 1.005^1543 ≈ $2,200
    protocolFeeBps: 5,
    lpFeeBps: 25,
    shiftMode: 1,        // Right
    shiftLabel: "Right",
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

function gaussian(x: number, center: number, sigma: number): number {
  const d = x - center;
  return Math.exp(-(d * d) / (2 * sigma * sigma));
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log("=== MnM AMM — Realistic Devnet Pools ===\n");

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

  if (balance < 1.5 * LAMPORTS_PER_SOL) {
    console.error("Need at least 1.5 SOL on devnet.");
    process.exit(1);
  }

  const userWallet = new (await import("@solana/web3.js")).PublicKey(USER_WALLET);

  // -------------------------------------------------------------------------
  // Step 1: Create token mints (one per unique symbol)
  // -------------------------------------------------------------------------
  console.log("1. Creating token mints...");

  const symbolToMint: Record<string, any> = {};
  const allSymbols = new Set<string>();
  for (const p of POOLS) {
    allSymbols.add(p.symbolX);
    allSymbols.add(p.symbolY);
  }

  for (const symbol of allSymbols) {
    const mint = await createMint(connection, payer, payer.publicKey, null, DECIMALS);
    symbolToMint[symbol] = mint;
    console.log(`   ${symbol}: ${mint.toBase58()}`);
  }
  console.log();

  // -------------------------------------------------------------------------
  // Step 2: Create ATAs and mint tokens for payer
  // -------------------------------------------------------------------------
  console.log("2. Minting tokens to payer...");
  const MINT_AMOUNT = 100_000_000 * Math.pow(10, DECIMALS); // 100M each

  const payerAtas: Record<string, any> = {};
  for (const [symbol, mint] of Object.entries(symbolToMint)) {
    const ata = await createAssociatedTokenAccount(connection, payer, mint, payer.publicKey);
    payerAtas[symbol] = ata;
    await mintTo(connection, payer, mint, ata, payer, MINT_AMOUNT);
    console.log(`   Minted 100M ${symbol}`);
  }
  console.log();

  // -------------------------------------------------------------------------
  // Step 3: Mint tokens to user wallet for testing
  // -------------------------------------------------------------------------
  console.log(`3. Minting tokens to user wallet (${USER_WALLET.slice(0, 8)}...)...`);
  const USER_MINT_AMOUNT = 10_000 * Math.pow(10, DECIMALS); // 10K each

  for (const [symbol, mint] of Object.entries(symbolToMint)) {
    const userAta = await getOrCreateAssociatedTokenAccount(
      connection, payer, mint, userWallet
    );
    await mintTo(connection, payer, mint, userAta.address, payer, USER_MINT_AMOUNT);
    console.log(`   Sent 10,000 ${symbol}`);
  }
  console.log();

  // -------------------------------------------------------------------------
  // Step 4: Create pools
  // -------------------------------------------------------------------------
  const poolAddresses: string[] = [];

  for (let i = 0; i < POOLS.length; i++) {
    const cfg = POOLS[i];
    const mintX = symbolToMint[cfg.symbolX];
    const mintY = symbolToMint[cfg.symbolY];
    const binArrayIndex = binIdToBinArrayIndex(cfg.activeBinId);

    console.log(`\n${"─".repeat(60)}`);
    console.log(`Pool ${i + 1}/${POOLS.length}: ${cfg.label}`);
    console.log(`  binStep=${cfg.binStep} (${cfg.binStep / 100}%) | activeBin=${cfg.activeBinId} | shift=${cfg.shiftLabel}`);
    console.log(`  binArrayIndex=${binArrayIndex}`);
    console.log(`${"─".repeat(60)}`);

    // Price verification
    const expectedPrice = Math.pow(1 + cfg.binStep / 10000, cfg.activeBinId);
    console.log(`  Expected price: ${expectedPrice.toFixed(4)} ${cfg.symbolY} per ${cfg.symbolX}`);

    // 4a: Initialize pool (5-step)
    console.log("  Creating pool...");
    const tx1 = await client.initializePool(mintX, mintY, cfg.binStep, cfg.activeBinId, cfg.protocolFeeBps, cfg.lpFeeBps);
    console.log(`    initialize_pool: ${tx1}`);

    const [pool] = getPoolAddress(mintX, mintY, cfg.binStep, PROGRAM_ID);
    console.log(`    Pool: ${pool.toBase58()}`);
    poolAddresses.push(pool.toBase58());

    const tx2 = await client.initializeTickMap(pool);
    console.log(`    initialize_tick_map: ${tx2}`);

    const tx3 = await client.initializeVaults(pool, mintX, mintY);
    console.log(`    initialize_vaults: ${tx3}`);

    const tx4 = await client.initializeBinArray(pool, binArrayIndex);
    console.log(`    initialize_bin_array(${binArrayIndex}): ${tx4}`);

    // Position at a bin within this array
    const positionLowerBinId = binArrayIndex * 64;
    const tx5 = await client.initializePosition(pool, positionLowerBinId);
    console.log(`    initialize_position(lowerBin=${positionLowerBinId}): ${tx5}`);

    // 4b: Add bell-curve liquidity centered on activeBinId
    console.log("  Adding liquidity...");
    const arrayStart = binArrayIndex * 64;
    const arrayEnd = arrayStart + 63;
    const sigma = 12;
    const peakAmount = 500_000 * Math.pow(10, DECIMALS);

    const liquidityParams: Array<{ binId: number; amountX: BN; amountY: BN }> = [];
    for (let binId = arrayStart; binId <= arrayEnd; binId++) {
      const weight = gaussian(binId, cfg.activeBinId, sigma);
      const amount = Math.round(peakAmount * weight);
      if (amount < 1000) continue;

      let amountX: number;
      let amountY: number;

      if (binId < cfg.activeBinId) {
        amountX = Math.round(amount * 0.2);
        amountY = Math.round(amount * 0.8);
      } else if (binId > cfg.activeBinId) {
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

    console.log(`  Distributing across ${liquidityParams.length} bins (array ${binArrayIndex}, bins ${arrayStart}-${arrayEnd})`);

    const BATCH_SIZE = 10;
    for (let j = 0; j < liquidityParams.length; j += BATCH_SIZE) {
      const batch = liquidityParams.slice(j, j + BATCH_SIZE);
      const batchTx = await client.addLiquidity(
        pool, binArrayIndex, batch, positionLowerBinId, payerAtas[cfg.symbolX], payerAtas[cfg.symbolY]
      );
      console.log(`    add_liquidity batch ${Math.floor(j / BATCH_SIZE) + 1}: ${batchTx}`);
      await sleep(500);
    }

    // 4c: Configure shifting
    if (cfg.shiftMode !== 0) {
      console.log(`  Enabling shift mode: ${cfg.shiftLabel}...`);
      await client.configureShift(pool, 1, cfg.shiftMode, 4, new BN(0));
      await client.setShiftMode(pool, positionLowerBinId, cfg.shiftMode);
      console.log(`    Shift configured`);
    }

    // Skip demo swaps — they distort the bell curve when shift mode is active

    // Verify
    const poolState = await client.fetchPool(pool);
    const livePrice = Math.pow(1 + cfg.binStep / 10000, poolState.activeBinId);
    console.log(`  Live: activeBin=${poolState.activeBinId}, price=${livePrice.toFixed(4)}`);
  }

  // -------------------------------------------------------------------------
  // Summary & .env.local
  // -------------------------------------------------------------------------
  const finalBalance = await connection.getBalance(payer.publicKey);

  console.log(`\n${"═".repeat(60)}`);
  console.log("DONE — Realistic Pools Created");
  console.log(`${"═".repeat(60)}\n`);

  POOLS.forEach((cfg, i) => {
    const price = Math.pow(1 + cfg.binStep / 10000, cfg.activeBinId);
    console.log(`  ${cfg.label} (${cfg.shiftLabel})`);
    console.log(`    ${poolAddresses[i]}`);
    console.log(`    Price: ${price.toFixed(4)} ${cfg.symbolY}/${cfg.symbolX}`);
  });

  console.log(`\n  SOL spent: ${((balance - finalBalance) / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
  console.log(`  Remaining: ${(finalBalance / LAMPORTS_PER_SOL).toFixed(4)} SOL`);

  // Write .env.local
  const envPath = path.join(__dirname, "..", "app", ".env.local");
  let envContent = "";
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, "utf-8");
  }

  // DEMO_POOL_ADDRESS — first pool (SOL/USDC)
  const demoLine = `NEXT_PUBLIC_DEMO_POOL_ADDRESS=${poolAddresses[0]}`;
  if (envContent.includes("NEXT_PUBLIC_DEMO_POOL_ADDRESS")) {
    envContent = envContent.replace(/NEXT_PUBLIC_DEMO_POOL_ADDRESS=.*/, demoLine);
  } else {
    envContent += `\n${demoLine}`;
  }

  // SEED_POOLS — all pools
  const seedLine = `NEXT_PUBLIC_SEED_POOLS=${poolAddresses.join(",")}`;
  if (envContent.includes("NEXT_PUBLIC_SEED_POOLS")) {
    envContent = envContent.replace(/NEXT_PUBLIC_SEED_POOLS=.*/, seedLine);
  } else {
    envContent += `\n${seedLine}`;
  }

  // TOKEN_SYMBOLS — map mint addresses to display symbols
  const symbols: Record<string, string> = {};
  for (const [symbol, mint] of Object.entries(symbolToMint)) {
    symbols[mint.toBase58()] = symbol;
  }
  const symbolsLine = `NEXT_PUBLIC_TOKEN_SYMBOLS=${JSON.stringify(symbols)}`;
  if (envContent.includes("NEXT_PUBLIC_TOKEN_SYMBOLS")) {
    envContent = envContent.replace(/NEXT_PUBLIC_TOKEN_SYMBOLS=.*/, symbolsLine);
  } else {
    envContent += `\n${symbolsLine}`;
  }

  envContent = envContent.replace(/\n{3,}/g, "\n\n").trim() + "\n";
  fs.writeFileSync(envPath, envContent);

  console.log(`\nWrote to ${envPath}`);
  console.log(`  ${demoLine}`);
  console.log(`  ${seedLine}`);
  console.log(`  ${symbolsLine}`);
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
