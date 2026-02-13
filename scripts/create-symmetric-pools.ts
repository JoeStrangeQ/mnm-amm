/**
 * Create 3 demo pools with perfectly symmetric gaussian bin distributions.
 * NO swaps are executed — the on-chain data will be a clean bell curve.
 *
 * Pool 1: binStep=10  (Narrow)   — Shift: Both
 * Pool 2: binStep=50  (Standard) — Shift: Right
 * Pool 3: binStep=100 (Wide)     — Shift: Left
 *
 * Usage: npx ts-node scripts/create-symmetric-pools.ts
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

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const KEYPAIR_PATH =
  process.env.WALLET_KEYPAIR_PATH ||
  path.join(process.env.HOME || "~", ".config/solana/id.json");

const ACTIVE_BIN_ID = 32;
const DECIMALS = 6;

const POOLS = [
  { binStep: 10, label: "Narrow", shiftMode: 3, shiftLabel: "Both ↔", protocolFeeBps: 5, lpFeeBps: 10 },
  { binStep: 50, label: "Standard", shiftMode: 1, shiftLabel: "Right →", protocolFeeBps: 10, lpFeeBps: 30 },
  { binStep: 100, label: "Wide", shiftMode: 2, shiftLabel: "← Left", protocolFeeBps: 20, lpFeeBps: 50 },
];

function loadKeypair(): Keypair {
  const raw = JSON.parse(fs.readFileSync(KEYPAIR_PATH, "utf-8"));
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Gaussian bell curve — perfectly symmetric around center */
function gaussian(x: number, center: number, sigma: number): number {
  return Math.exp(-((x - center) ** 2) / (2 * sigma * sigma));
}

async function main() {
  console.log("=== MnM AMM — Symmetric Demo Pools ===\n");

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
    console.log("Low balance, requesting airdrop...");
    const sig = await connection.requestAirdrop(payer.publicKey, 2 * LAMPORTS_PER_SOL);
    await connection.confirmTransaction(sig, "confirmed");
    console.log("Airdrop received.\n");
  }

  // Create token mints
  console.log("1. Creating token mints...");
  const mintX = await createMint(connection, payer, payer.publicKey, null, DECIMALS);
  const mintY = await createMint(connection, payer, payer.publicKey, null, DECIMALS);
  console.log(`   MNX: ${mintX.toBase58()}`);
  console.log(`   MNY: ${mintY.toBase58()}\n`);

  // Create ATAs and mint
  console.log("2. Minting tokens...");
  const userAtaX = await createAssociatedTokenAccount(connection, payer, mintX, payer.publicKey);
  const userAtaY = await createAssociatedTokenAccount(connection, payer, mintY, payer.publicKey);
  const MINT_AMOUNT = 30_000_000 * Math.pow(10, DECIMALS);
  await mintTo(connection, payer, mintX, userAtaX, payer, MINT_AMOUNT);
  await mintTo(connection, payer, mintY, userAtaY, payer, MINT_AMOUNT);
  console.log(`   Minted 30M each\n`);

  const poolAddresses: string[] = [];

  for (let i = 0; i < POOLS.length; i++) {
    const cfg = POOLS[i];
    console.log(`\n── Pool ${i + 1}/3: ${cfg.label} (binStep=${cfg.binStep}) — ${cfg.shiftLabel} ──`);

    // Init pool
    const tx1 = await client.initializePool(mintX, mintY, cfg.binStep, ACTIVE_BIN_ID, cfg.protocolFeeBps, cfg.lpFeeBps);
    const [pool] = getPoolAddress(mintX, mintY, cfg.binStep, PROGRAM_ID);
    console.log(`   Pool: ${pool.toBase58()}`);
    poolAddresses.push(pool.toBase58());

    await client.initializeTickMap(pool);
    await client.initializeVaults(pool, mintX, mintY);
    await client.initializeBinArray(pool, 0);
    await client.initializePosition(pool, 0);
    await sleep(500);

    // Add SYMMETRIC gaussian liquidity — 50/50 X/Y, centered exactly on ACTIVE_BIN_ID
    console.log("   Adding symmetric gaussian liquidity...");
    const sigma = 10;
    const peakAmount = 200_000 * Math.pow(10, DECIMALS);

    const liquidityParams: Array<{ binId: number; amountX: BN; amountY: BN }> = [];
    for (let binId = 5; binId <= 59; binId++) {
      const weight = gaussian(binId, ACTIVE_BIN_ID, sigma);
      const amount = Math.round(peakAmount * weight);
      if (amount < 1000) continue;

      // Perfectly equal 50/50 split — no directional bias
      const half = Math.floor(amount / 2);
      liquidityParams.push({
        binId,
        amountX: new BN(half),
        amountY: new BN(half),
      });
    }

    console.log(`   ${liquidityParams.length} bins, centered on bin ${ACTIVE_BIN_ID}`);

    const BATCH_SIZE = 10;
    for (let j = 0; j < liquidityParams.length; j += BATCH_SIZE) {
      const batch = liquidityParams.slice(j, j + BATCH_SIZE);
      await client.addLiquidity(pool, 0, batch, 0, userAtaX, userAtaY);
      console.log(`   Batch ${Math.floor(j / BATCH_SIZE) + 1}/${Math.ceil(liquidityParams.length / BATCH_SIZE)} done`);
      await sleep(500);
    }

    // Configure shift
    if (cfg.shiftMode !== 0) {
      await client.configureShift(pool, 1, cfg.shiftMode, 4, new BN(0));
      await client.setShiftMode(pool, 0, cfg.shiftMode);
      console.log(`   Shift: ${cfg.shiftLabel}`);
    }

    // NO SWAPS — keep the distribution perfectly symmetric
    console.log("   ✅ No swaps — distribution stays symmetric");
  }

  // Write env
  const envPath = path.join(__dirname, "..", "app", ".env.local");
  let envContent = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf-8") : "";

  const demoLine = `NEXT_PUBLIC_DEMO_POOL_ADDRESS=${poolAddresses[0]}`;
  const seedLine = `NEXT_PUBLIC_SEED_POOLS=${poolAddresses.join(",")}`;
  const symbols: Record<string, string> = {};
  symbols[mintX.toBase58()] = "MNX";
  symbols[mintY.toBase58()] = "MNY";
  const symbolsLine = `NEXT_PUBLIC_TOKEN_SYMBOLS=${JSON.stringify(symbols)}`;

  // Replace or append
  for (const [key, line] of [
    ["NEXT_PUBLIC_DEMO_POOL_ADDRESS", demoLine],
    ["NEXT_PUBLIC_SEED_POOLS", seedLine],
    ["NEXT_PUBLIC_TOKEN_SYMBOLS", symbolsLine],
  ]) {
    const regex = new RegExp(`${key}=.*`);
    if (envContent.match(regex)) {
      envContent = envContent.replace(regex, line);
    } else {
      envContent += `\n${line}`;
    }
  }

  envContent = envContent.replace(/\n{3,}/g, "\n\n").trim() + "\n";
  fs.writeFileSync(envPath, envContent);

  const finalBalance = await connection.getBalance(payer.publicKey);
  console.log(`\n${"═".repeat(50)}`);
  console.log("3 SYMMETRIC POOLS CREATED");
  console.log(`${"═".repeat(50)}`);
  POOLS.forEach((cfg, i) => {
    console.log(`  ${cfg.label} (binStep=${cfg.binStep}) — ${cfg.shiftLabel}`);
    console.log(`    ${poolAddresses[i]}`);
  });
  console.log(`\nSOL spent: ${((balance - finalBalance) / LAMPORTS_PER_SOL).toFixed(4)}`);
  console.log(`Remaining: ${(finalBalance / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
  console.log(`\nEnv written to ${envPath}`);
}

main().catch((err) => { console.error("Error:", err); process.exit(1); });
