#!/usr/bin/env npx ts-node
/**
 * Remove liquidity from a MnM pool position on mainnet.
 *
 * Usage:
 *   npx ts-node mainnet/cmd/test-remove-liquidity.ts \
 *     --pool <address> --lower-bin -5
 *   npx ts-node mainnet/cmd/test-remove-liquidity.ts --dry-run --pool <address> --lower-bin -5
 *
 * Args:
 *   --pool        Pool address (required)
 *   --lower-bin   Position lower bin ID (required — identifies the position)
 *   --shares      Comma-separated share amounts per bin (default: remove all)
 *   --dry-run     Simulate only
 */

import { PublicKey } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";
import { MnmClient } from "../../sdk/src/client";
import { getPositionAddress } from "../../sdk/src/pda";
import {
  parseArgs, createProvider, loadKeypair, PROGRAM_ID,
  info, success, fail, dryRunMsg,
} from "./common";

async function main() {
  const args = parseArgs();

  if (!args.extra["pool"] || !args.extra["lower-bin"]) {
    fail("--pool and --lower-bin are required");
  }

  const poolAddress = new PublicKey(args.extra["pool"]);
  const lowerBinId = parseInt(args.extra["lower-bin"], 10);

  const keypair = loadKeypair(args.walletPath);
  const provider = createProvider(args.rpcUrl, keypair);
  const client = new MnmClient(provider, PROGRAM_ID);

  const [positionAddress] = getPositionAddress(poolAddress, keypair.publicKey, lowerBinId, PROGRAM_ID);

  console.log("🔥 MnM Remove Liquidity");
  console.log(`   Pool:     ${poolAddress.toBase58()}`);
  console.log(`   Position: ${positionAddress.toBase58()}`);
  console.log(`   Wallet:   ${keypair.publicKey.toBase58()}`);
  if (args.dryRun) dryRunMsg();

  try {
    const position = await client.fetchPosition(positionAddress);
    info(`Position: bins ${position.lowerBinId} → ${position.upperBinId}`);

    const activeBins = position.liquidityShares.filter(s => !s.isZero()).length;
    info(`Active bins with liquidity: ${activeBins}`);

    // Default: remove all shares
    let sharesToRemove: BN[];
    if (args.extra["shares"]) {
      sharesToRemove = args.extra["shares"].split(",").map(s => new BN(s.trim()));
    } else {
      sharesToRemove = position.liquidityShares.map(s => s.clone());
    }

    if (args.dryRun) {
      const totalShares = sharesToRemove.reduce((s, v) => s.add(v), new BN(0));
      info(`Will remove ${totalShares.toString()} total shares across ${sharesToRemove.filter(s => !s.isZero()).length} bins`);
      success("Dry run complete");
      return;
    }

    info("Sending remove_liquidity transaction...");
    const sig = await client.removeLiquidity(
      poolAddress, lowerBinId, sharesToRemove,
      { computeUnitLimit: 400_000, computeUnitPrice: 50_000 }
    );

    success("Liquidity removed!", sig);
  } catch (err: any) {
    fail("Remove liquidity failed", err.message || err);
  }
}

main().catch(err => fail("Unexpected error", err));
