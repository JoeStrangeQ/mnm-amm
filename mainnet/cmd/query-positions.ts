#!/usr/bin/env npx ts-node
/**
 * Query positions for a wallet on MnM AMM mainnet.
 *
 * Usage:
 *   npx ts-node mainnet/cmd/query-positions.ts
 *   npx ts-node mainnet/cmd/query-positions.ts --wallet <path>
 *   npx ts-node mainnet/cmd/query-positions.ts --owner <pubkey>
 */

import { PublicKey } from "@solana/web3.js";
import { MnmClient } from "../../sdk/src/client";
import { parseArgs, createProvider, loadKeypair, PROGRAM_ID, info, fail, explorerAccountLink } from "./common";

async function main() {
  const args = parseArgs();
  const keypair = loadKeypair(args.walletPath);
  const provider = createProvider(args.rpcUrl, keypair);
  const client = new MnmClient(provider, PROGRAM_ID);

  const owner = args.extra["owner"]
    ? new PublicKey(args.extra["owner"])
    : keypair.publicKey;

  console.log(`🔍 Querying positions for ${owner.toBase58()}...\n`);

  try {
    const positions = await client.fetchAllPositionsByOwner(owner);

    if (positions.length === 0) {
      info("No positions found for this wallet.");
      return;
    }

    console.log(`Found ${positions.length} position(s):\n`);

    for (const { address, account: pos } of positions) {
      console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
      console.log(`  Position:    ${address.toBase58()}`);
      console.log(`  Pool:        ${pos.pool.toBase58()}`);
      console.log(`  Bin Range:   ${pos.lowerBinId} → ${pos.upperBinId}`);
      console.log(`  Shift Mode:  ${["static", "right", "left", "both"][pos.shiftMode] || pos.shiftMode}`);
      console.log(`  Fees Owed X: ${pos.feesOwedX.toString()}`);
      console.log(`  Fees Owed Y: ${pos.feesOwedY.toString()}`);

      const activeBins = pos.liquidityShares.filter(s => !s.isZero()).length;
      console.log(`  Active Bins: ${activeBins} / ${pos.upperBinId - pos.lowerBinId + 1}`);
      console.log(`  Explorer:    ${explorerAccountLink(address.toBase58())}`);
    }

    console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`Total: ${positions.length} position(s)`);
  } catch (err: any) {
    fail("Failed to query positions", err.message);
  }
}

main().catch(err => fail("Unexpected error", err));
