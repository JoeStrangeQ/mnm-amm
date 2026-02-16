#!/usr/bin/env npx ts-node
/**
 * Claim accumulated fees from a MnM pool position on mainnet.
 *
 * Usage:
 *   npx ts-node mainnet/cmd/test-claim-fees.ts --pool <address> --lower-bin -5
 *   npx ts-node mainnet/cmd/test-claim-fees.ts --dry-run --pool <address> --lower-bin -5
 *
 * Args:
 *   --pool        Pool address (required)
 *   --lower-bin   Position lower bin ID (required)
 *   --dry-run     Simulate only
 */

import { PublicKey } from "@solana/web3.js";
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

  console.log("💰 MnM Claim Fees");
  console.log(`   Pool:     ${poolAddress.toBase58()}`);
  console.log(`   Position: ${positionAddress.toBase58()}`);
  console.log(`   Wallet:   ${keypair.publicKey.toBase58()}`);
  if (args.dryRun) dryRunMsg();

  try {
    const position = await client.fetchPosition(positionAddress);
    info(`Fees owed X: ${position.feesOwedX.toString()}`);
    info(`Fees owed Y: ${position.feesOwedY.toString()}`);

    if (position.feesOwedX.isZero() && position.feesOwedY.isZero()) {
      info("No fees to claim.");
      return;
    }

    if (args.dryRun) {
      success("Dry run complete — fees are available to claim");
      return;
    }

    info("Sending claim_fees transaction...");
    const sig = await client.claimFees(
      poolAddress, lowerBinId,
      { computeUnitLimit: 200_000, computeUnitPrice: 50_000 }
    );

    success("Fees claimed!", sig);
  } catch (err: any) {
    fail("Claim fees failed", err.message || err);
  }
}

main().catch(err => fail("Unexpected error", err));
