#!/usr/bin/env npx ts-node
/**
 * MnM AMM Health Check — verify the mainnet deployment is operational.
 *
 * Checks:
 *   1. Program account exists on-chain
 *   2. Program is executable
 *   3. Pools are queryable via getProgramAccounts
 *   4. AMM API is responding (optional, if running)
 *
 * Usage:
 *   npx ts-node mainnet/cmd/health-check.ts
 *   npx ts-node mainnet/cmd/health-check.ts --rpc <url>
 */

import { Connection, PublicKey } from "@solana/web3.js";
import { parseArgs, PROGRAM_ID, DEFAULT_RPC_URL, info, success, fail, explorerAccountLink } from "./common";

async function main() {
  const args = parseArgs();
  const connection = new Connection(args.rpcUrl, "confirmed");

  console.log("🏥 MnM AMM Mainnet Health Check");
  console.log(`   RPC:     ${args.rpcUrl.replace(/\/[a-f0-9-]{36}/, "/***")}`);
  console.log(`   Program: ${PROGRAM_ID.toBase58()}`);
  console.log();

  let checks = 0;
  let passed = 0;

  // 1. Program exists
  checks++;
  try {
    const accountInfo = await connection.getAccountInfo(PROGRAM_ID);
    if (!accountInfo) {
      fail("Program account not found on-chain");
    }
    if (!accountInfo!.executable) {
      fail("Program account exists but is NOT executable");
    }
    passed++;
    info(`✅ Program exists and is executable (${accountInfo!.data.length} bytes)`);
    info(`   Owner: ${accountInfo!.owner.toBase58()}`);
    info(`   ${explorerAccountLink(PROGRAM_ID.toBase58())}`);
  } catch (err: any) {
    fail("Failed to fetch program account", err.message);
  }

  // 2. Query pools
  checks++;
  try {
    const accounts = await connection.getProgramAccounts(PROGRAM_ID, {
      filters: [{ dataSize: 384 }], // 8 disc + 376 pool
    });
    passed++;
    info(`✅ Pool query successful — ${accounts.length} pool(s) found`);
    for (const { pubkey } of accounts) {
      info(`   Pool: ${pubkey.toBase58()}`);
    }
  } catch (err: any) {
    console.error(`❌ Pool query failed: ${err.message}`);
  }

  // 3. RPC latency
  checks++;
  try {
    const start = Date.now();
    const slot = await connection.getSlot();
    const latency = Date.now() - start;
    passed++;
    info(`✅ RPC responsive — slot ${slot}, latency ${latency}ms`);
  } catch (err: any) {
    console.error(`❌ RPC latency check failed: ${err.message}`);
  }

  // 4. AMM API (optional)
  checks++;
  const apiPort = process.env.MNM_API_PORT || "3080";
  try {
    const resp = await fetch(`http://localhost:${apiPort}/health`);
    if (resp.ok) {
      passed++;
      info(`✅ AMM API responding on port ${apiPort}`);
    } else {
      info(`⚠️  AMM API returned ${resp.status} (may not be running)`);
      passed++; // non-critical
    }
  } catch {
    info(`⚠️  AMM API not reachable on port ${apiPort} (not running?)`);
    passed++; // non-critical
  }

  // Summary
  console.log();
  if (passed === checks) {
    success(`All ${checks} checks passed`);
  } else {
    console.log(`\n⚠️  ${passed}/${checks} checks passed`);
    process.exit(1);
  }
}

main().catch(err => fail("Unexpected error", err));
