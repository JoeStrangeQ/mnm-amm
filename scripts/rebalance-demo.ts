/**
 * Rebalance demo pools: remove all liquidity from position at lowerBinId=0,
 * then re-add with symmetric gaussian bell curve (50/50 X/Y split).
 *
 * Reads pool addresses from app/.env.local NEXT_PUBLIC_SEED_POOLS.
 *
 * Usage: npx ts-node scripts/rebalance-demo.ts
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
import { getAssociatedTokenAddress } from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";

import { MnmClient } from "../sdk/src/client";

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const KEYPAIR_PATH =
  process.env.WALLET_KEYPAIR_PATH ||
  path.join(process.env.HOME || "~", ".config/solana/id.json");
const DECIMALS = 6;
const BATCH_SIZE = 10;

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

function loadSeedPools(): string[] {
  const envPath = path.join(__dirname, "..", "app", ".env.local");
  if (!fs.existsSync(envPath)) return [];
  const content = fs.readFileSync(envPath, "utf-8");
  const match = content.match(/NEXT_PUBLIC_SEED_POOLS=(.+)/);
  if (!match) return [];
  return match[1].trim().split(",").filter(Boolean);
}

async function main() {
  const poolAddresses = loadSeedPools();
  if (poolAddresses.length === 0) {
    console.log("No SEED_POOLS found in app/.env.local. Run devnet-showcase.ts instead.");
    process.exit(1);
  }

  console.log(`=== Rebalancing ${poolAddresses.length} demo pools ===\n`);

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

  for (let i = 0; i < poolAddresses.length; i++) {
    const poolPk = new PublicKey(poolAddresses[i]);
    console.log(`\n${"─".repeat(60)}`);
    console.log(`Pool ${i + 1}/${poolAddresses.length}: ${poolPk.toBase58()}`);
    console.log(`${"─".repeat(60)}`);

    try {
      const poolState = await client.fetchPool(poolPk);
      const mintX = poolState.tokenMintX;
      const mintY = poolState.tokenMintY;
      const activeBinId = poolState.activeBinId;
      console.log(`  Active bin: ${activeBinId}`);

      const userAtaX = await getAssociatedTokenAddress(mintX, payer.publicKey);
      const userAtaY = await getAssociatedTokenAddress(mintY, payer.publicKey);

      // Fetch position at lowerBinId=0
      const position = await client.fetchPositionByParams(poolPk, payer.publicKey, 0);
      console.log(`  Position lowerBinId=${position.lowerBinId}, upperBinId=${position.upperBinId}`);

      // Step 1: Remove all existing liquidity
      console.log("  Removing existing liquidity...");
      const binIds: number[] = [];
      const amounts: BN[] = [];
      for (let j = 0; j < position.liquidityShares.length; j++) {
        if (position.liquidityShares[j].gt(new BN(0))) {
          binIds.push(position.lowerBinId + j);
          amounts.push(position.liquidityShares[j]);
        }
      }

      if (binIds.length > 0) {
        for (let j = 0; j < binIds.length; j += BATCH_SIZE) {
          const batchBinIds = binIds.slice(j, j + BATCH_SIZE);
          const batchAmounts = amounts.slice(j, j + BATCH_SIZE);
          const tx = await client.removeLiquidity(
            poolPk, 0, 0, batchBinIds, batchAmounts, userAtaX, userAtaY
          );
          console.log(`    remove batch ${Math.floor(j / BATCH_SIZE) + 1}: ${tx}`);
          await sleep(1000);
        }
      } else {
        console.log("    No liquidity to remove.");
      }

      // Step 2: Re-add with gaussian bell curve (50/50 split)
      console.log("  Adding balanced gaussian liquidity...");
      const sigma = 10;
      const peakAmount = 200_000 * Math.pow(10, DECIMALS);
      const liquidityParams: Array<{ binId: number; amountX: BN; amountY: BN }> = [];

      for (let binId = 5; binId <= 59; binId++) {
        const weight = gaussian(binId, activeBinId, sigma);
        const amount = Math.round(peakAmount * weight);
        if (amount < 1000) continue;
        liquidityParams.push({
          binId,
          amountX: new BN(Math.round(amount * 0.5)),
          amountY: new BN(Math.round(amount * 0.5)),
        });
      }

      for (let j = 0; j < liquidityParams.length; j += BATCH_SIZE) {
        const batch = liquidityParams.slice(j, j + BATCH_SIZE);
        const tx = await client.addLiquidity(
          poolPk, 0, batch, 0, userAtaX, userAtaY
        );
        console.log(`    add batch ${Math.floor(j / BATCH_SIZE) + 1}: ${tx}`);
        await sleep(1000);
      }

      console.log(`  ✅ Pool ${i + 1} rebalanced (${liquidityParams.length} bins)`);
    } catch (err: any) {
      console.error(`  ❌ Error on pool ${i + 1}: ${err.message}`);
    }
  }

  const finalBalance = await connection.getBalance(payer.publicKey);
  console.log(`\n${"═".repeat(60)}`);
  console.log(`Rebalance complete. SOL spent: ${((balance - finalBalance) / LAMPORTS_PER_SOL).toFixed(4)}`);
  console.log(`Remaining: ${(finalBalance / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
