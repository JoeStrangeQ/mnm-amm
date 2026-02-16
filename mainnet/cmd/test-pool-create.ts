#!/usr/bin/env npx ts-node
/**
 * Create a new pool on MnM AMM mainnet.
 *
 * Usage:
 *   npx ts-node mainnet/cmd/test-pool-create.ts \
 *     --mint-x <address> --mint-y <address> \
 *     --bin-step 10 --active-bin 0 \
 *     --protocol-fee 30 --lp-fee 20
 *   npx ts-node mainnet/cmd/test-pool-create.ts --dry-run ...
 *
 * Args:
 *   --mint-x        Token X mint (required)
 *   --mint-y        Token Y mint (required)
 *   --bin-step      Bin step in bps (default: 10)
 *   --active-bin    Initial active bin ID (default: 0)
 *   --protocol-fee  Protocol fee in bps (default: 30)
 *   --lp-fee        LP fee in bps (default: 20)
 *   --dry-run       Simulate only
 */

import { PublicKey } from "@solana/web3.js";
import { MnmClient } from "../../sdk/src/client";
import { getPoolAddress } from "../../sdk/src/pda";
import {
  parseArgs, createProvider, loadKeypair, PROGRAM_ID,
  info, success, fail, dryRunMsg, explorerAccountLink,
} from "./common";

async function main() {
  const args = parseArgs();

  if (!args.extra["mint-x"] || !args.extra["mint-y"]) {
    fail("--mint-x and --mint-y are required");
  }

  const mintX = new PublicKey(args.extra["mint-x"]);
  const mintY = new PublicKey(args.extra["mint-y"]);
  const binStep = parseInt(args.extra["bin-step"] || "10", 10);
  const activeBinId = parseInt(args.extra["active-bin"] || "0", 10);
  const protocolFeeBps = parseInt(args.extra["protocol-fee"] || "30", 10);
  const lpFeeBps = parseInt(args.extra["lp-fee"] || "20", 10);

  const keypair = loadKeypair(args.walletPath);
  const provider = createProvider(args.rpcUrl, keypair);
  const client = new MnmClient(provider, PROGRAM_ID);

  const [poolAddress] = getPoolAddress(mintX, mintY, binStep, PROGRAM_ID);

  console.log("🏗️  MnM Pool Creation");
  console.log(`   Token X:       ${mintX.toBase58()}`);
  console.log(`   Token Y:       ${mintY.toBase58()}`);
  console.log(`   Bin Step:      ${binStep} bps`);
  console.log(`   Active Bin:    ${activeBinId}`);
  console.log(`   Protocol Fee:  ${protocolFeeBps} bps`);
  console.log(`   LP Fee:        ${lpFeeBps} bps`);
  console.log(`   Expected Pool: ${poolAddress.toBase58()}`);
  console.log(`   Authority:     ${keypair.publicKey.toBase58()}`);
  if (args.dryRun) dryRunMsg();

  try {
    // Check if pool already exists
    const existing = await provider.connection.getAccountInfo(poolAddress);
    if (existing) {
      fail(`Pool already exists at ${poolAddress.toBase58()}`);
    }

    if (args.dryRun) {
      info("Pool address available — ready to create");
      info(`Estimated cost: ~0.05 SOL (pool + tick map + vaults + bin array rent)`);

      const balance = await provider.connection.getBalance(keypair.publicKey);
      info(`Wallet balance: ${(balance / 1e9).toFixed(4)} SOL`);

      success("Dry run complete");
      return;
    }

    // Full pool creation (5 steps in one call)
    info("Creating pool (initPool + tickMap + vaults + binArray + position)...");
    const sig = await client.createPool(
      mintX, mintY, binStep, activeBinId, protocolFeeBps, lpFeeBps,
      { computeUnitLimit: 400_000, computeUnitPrice: 50_000 }
    );

    success("Pool created!", sig);
    info(`Pool address: ${poolAddress.toBase58()}`);
    info(`Explorer: ${explorerAccountLink(poolAddress.toBase58())}`);
  } catch (err: any) {
    fail("Pool creation failed", err.message || err);
  }
}

main().catch(err => fail("Unexpected error", err));
