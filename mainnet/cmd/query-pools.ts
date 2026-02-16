#!/usr/bin/env npx ts-node
/**
 * Query all MnM AMM pools on mainnet.
 *
 * Usage:
 *   npx ts-node mainnet/cmd/query-pools.ts
 *   npx ts-node mainnet/cmd/query-pools.ts --rpc <url>
 */

import { MnmClient } from "../../sdk/src/client";
import { parseArgs, createProvider, loadKeypair, PROGRAM_ID, info, fail, explorerAccountLink } from "./common";

async function main() {
  const args = parseArgs();
  // Read-only — keypair only needed for provider construction
  const keypair = loadKeypair(args.walletPath);
  const provider = createProvider(args.rpcUrl, keypair);
  const client = new MnmClient(provider, PROGRAM_ID);

  console.log("🔍 Querying all MnM pools on mainnet...\n");

  try {
    const pools = await client.fetchAllPools();

    if (pools.length === 0) {
      info("No pools found. The program may not have any initialized pools yet.");
      return;
    }

    console.log(`Found ${pools.length} pool(s):\n`);

    for (const { address, account: pool } of pools) {
      console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
      console.log(`  Pool:          ${address.toBase58()}`);
      console.log(`  Token X:       ${pool.tokenMintX.toBase58()}`);
      console.log(`  Token Y:       ${pool.tokenMintY.toBase58()}`);
      console.log(`  Active Bin:    ${pool.activeBinId}`);
      console.log(`  Bin Step:      ${pool.binStep} bps`);
      console.log(`  LP Fee:        ${pool.lpFeeBps} bps`);
      console.log(`  Protocol Fee:  ${pool.protocolFeeBps} bps`);
      console.log(`  Liquidity X:   ${pool.totalLiquidityX.toString()}`);
      console.log(`  Liquidity Y:   ${pool.totalLiquidityY.toString()}`);
      console.log(`  Paused:        ${pool.isPaused}`);
      console.log(`  Shift Enabled: ${pool.shiftEnabled ? "yes" : "no"}`);
      console.log(`  Explorer:      ${explorerAccountLink(address.toBase58())}`);
    }

    console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`Total: ${pools.length} pool(s)`);
  } catch (err: any) {
    fail("Failed to query pools", err.message);
  }
}

main().catch(err => fail("Unexpected error", err));
