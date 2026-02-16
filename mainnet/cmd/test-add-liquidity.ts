#!/usr/bin/env npx ts-node
/**
 * Add liquidity to an existing MnM pool on mainnet.
 *
 * Usage:
 *   npx ts-node mainnet/cmd/test-add-liquidity.ts \
 *     --pool <address> --lower-bin -5 --upper-bin 5 \
 *     --amount-x 1000000 --amount-y 1000000
 *   npx ts-node mainnet/cmd/test-add-liquidity.ts --dry-run ...
 *
 * Args:
 *   --pool        Pool address (required)
 *   --lower-bin   Lower bin ID (required)
 *   --upper-bin   Upper bin ID (required)
 *   --amount-x    Token X amount per bin (raw units, required)
 *   --amount-y    Token Y amount per bin (raw units, required)
 *   --dry-run     Simulate only
 */

import { PublicKey } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";
import { MnmClient } from "../../sdk/src/client";
import type { LiquidityParam } from "../../sdk/src/types";
import {
  parseArgs, createProvider, loadKeypair, PROGRAM_ID,
  info, success, fail, dryRunMsg,
} from "./common";

async function main() {
  const args = parseArgs();

  if (!args.extra["pool"] || !args.extra["lower-bin"] || !args.extra["upper-bin"]) {
    fail("--pool, --lower-bin, --upper-bin are required");
  }

  const poolAddress = new PublicKey(args.extra["pool"]);
  const lowerBin = parseInt(args.extra["lower-bin"], 10);
  const upperBin = parseInt(args.extra["upper-bin"], 10);
  const amountX = new BN(args.extra["amount-x"] || "1000000");
  const amountY = new BN(args.extra["amount-y"] || "1000000");

  const keypair = loadKeypair(args.walletPath);
  const provider = createProvider(args.rpcUrl, keypair);
  const client = new MnmClient(provider, PROGRAM_ID);

  console.log("💧 MnM Add Liquidity");
  console.log(`   Pool:      ${poolAddress.toBase58()}`);
  console.log(`   Bin Range: ${lowerBin} → ${upperBin}`);
  console.log(`   Amount X:  ${amountX.toString()} per bin`);
  console.log(`   Amount Y:  ${amountY.toString()} per bin`);
  console.log(`   Wallet:    ${keypair.publicKey.toBase58()}`);
  if (args.dryRun) dryRunMsg();

  try {
    const pool = await client.fetchPool(poolAddress);
    info(`Active bin: ${pool.activeBinId}`);

    // Build liquidity params for each bin
    const params: LiquidityParam[] = [];
    for (let binId = lowerBin; binId <= upperBin; binId++) {
      params.push({
        binId,
        amountX: binId <= pool.activeBinId ? amountX : new BN(0),
        amountY: binId >= pool.activeBinId ? amountY : new BN(0),
      });
    }

    if (args.dryRun) {
      info(`Will deposit into ${params.length} bins`);
      const totalX = params.reduce((s, p) => s.add(p.amountX), new BN(0));
      const totalY = params.reduce((s, p) => s.add(p.amountY), new BN(0));
      info(`Total X: ${totalX.toString()}, Total Y: ${totalY.toString()}`);
      success("Dry run complete");
      return;
    }

    info("Sending add_liquidity transaction...");
    const sig = await client.addLiquidity(
      poolAddress, lowerBin, params,
      { computeUnitLimit: 400_000, computeUnitPrice: 50_000 }
    );

    success("Liquidity added!", sig);
  } catch (err: any) {
    fail("Add liquidity failed", err.message || err);
  }
}

main().catch(err => fail("Unexpected error", err));
