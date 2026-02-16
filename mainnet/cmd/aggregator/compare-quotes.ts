#!/usr/bin/env npx ts-node
/**
 * Compare MnM off-chain quote vs actual on-chain swap result.
 *
 * This is the critical integration test: does our quote engine predict
 * the same output as the on-chain program?
 *
 * Usage:
 *   npx ts-node mainnet/cmd/aggregator/compare-quotes.ts \
 *     --pool <address> --amount 1000 --x-to-y
 *   npx ts-node mainnet/cmd/aggregator/compare-quotes.ts --dry-run ...
 *
 * This script:
 *   1. Gets an off-chain quote from the API
 *   2. Executes the swap on-chain (unless --dry-run)
 *   3. Compares expected vs actual output
 *
 * ⚠️ This sends a REAL transaction unless --dry-run is specified!
 */

import { PublicKey } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";
import { getAssociatedTokenAddress } from "@solana/spl-token";
import { MnmClient } from "../../../sdk/src/client";
import {
  parseArgs, createProvider, loadKeypair, PROGRAM_ID,
  info, success, fail, dryRunMsg,
} from "../common";

async function main() {
  const args = parseArgs();
  const port = args.extra["port"] || process.env.MNM_API_PORT || "3080";
  const baseUrl = `http://localhost:${port}`;

  if (!args.extra["pool"]) {
    fail("--pool <address> is required");
  }

  const poolAddr = args.extra["pool"];
  const amount = parseInt(args.extra["amount"] || "1000", 10);
  const swapXtoY = !process.argv.includes("--y-to-x");

  const keypair = loadKeypair(args.walletPath);
  const provider = createProvider(args.rpcUrl, keypair);
  const client = new MnmClient(provider, PROGRAM_ID);

  console.log("🔬 Quote Comparison Test");
  console.log(`   Pool:      ${poolAddr}`);
  console.log(`   Amount:    ${amount}`);
  console.log(`   Direction: ${swapXtoY ? "X → Y" : "Y → X"}`);
  if (args.dryRun) dryRunMsg();

  // 1. Fetch pool state for mints
  const pool = await client.fetchPool(new PublicKey(poolAddr));
  const inputMint = swapXtoY ? pool.tokenMintX : pool.tokenMintY;
  const outputMint = swapXtoY ? pool.tokenMintY : pool.tokenMintX;

  // 2. Get off-chain quote
  let offChainOut: number;
  try {
    const url = `${baseUrl}/quote?inputMint=${inputMint.toBase58()}&outputMint=${outputMint.toBase58()}&amount=${amount}&pool=${poolAddr}`;
    const resp = await fetch(url);
    if (!resp.ok) fail(`Quote API returned ${resp.status}`);
    const quote = await resp.json();
    offChainOut = parseInt(quote.outAmount, 10);
    info(`Off-chain quote: ${amount} in → ${offChainOut} out (fee: ${quote.feeAmount})`);
  } catch (err: any) {
    fail("Failed to get off-chain quote — is the API running?", err.message);
    return;
  }

  if (args.dryRun) {
    info("Dry run — skipping on-chain swap comparison");
    info(`Off-chain quote predicts: ${offChainOut} output tokens`);
    success("Off-chain quote retrieved successfully");
    return;
  }

  // 3. Check pre-swap balance
  const userTokenOut = await getAssociatedTokenAddress(outputMint, keypair.publicKey);
  let preBalance: number;
  try {
    const bal = await provider.connection.getTokenAccountBalance(userTokenOut);
    preBalance = parseInt(bal.value.amount, 10);
  } catch {
    preBalance = 0;
  }

  // 4. Execute on-chain swap
  info("Executing on-chain swap...");
  const sig = await client.swap(
    new PublicKey(poolAddr),
    new BN(amount),
    new BN(0), // no min for comparison test
    swapXtoY,
    { computeUnitLimit: 400_000, computeUnitPrice: 50_000 }
  );
  info(`Swap tx: ${sig}`);

  // 5. Check post-swap balance
  await new Promise(resolve => setTimeout(resolve, 2000)); // wait for confirmation
  let postBalance: number;
  try {
    const bal = await provider.connection.getTokenAccountBalance(userTokenOut);
    postBalance = parseInt(bal.value.amount, 10);
  } catch {
    postBalance = 0;
  }

  const actualOut = postBalance - preBalance;
  const diff = Math.abs(actualOut - offChainOut);
  const diffPct = offChainOut > 0 ? (diff / offChainOut * 100).toFixed(4) : "N/A";

  console.log();
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`  Off-chain quote: ${offChainOut}`);
  console.log(`  On-chain actual: ${actualOut}`);
  console.log(`  Difference:      ${diff} (${diffPct}%)`);
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

  if (diff === 0) {
    success("Perfect match! Off-chain quote == on-chain result");
  } else if (parseFloat(diffPct as string) < 0.01) {
    success(`Near-perfect match (${diffPct}% difference — likely rounding)`);
  } else {
    console.error(`\n⚠️  Quote mismatch: ${diffPct}% difference`);
    console.error("This may indicate a bug in the off-chain quote engine.");
    process.exit(1);
  }
}

main().catch(err => fail("Unexpected error", err));
