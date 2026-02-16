#!/usr/bin/env npx ts-node
/**
 * Test the MnM AMM quote API (amm-api crate).
 *
 * Assumes the API is running locally (cargo run -p mnm-amm-api).
 *
 * Usage:
 *   npx ts-node mainnet/cmd/aggregator/test-quote-api.ts
 *   npx ts-node mainnet/cmd/aggregator/test-quote-api.ts --port 3080 --pool <address>
 */

import { parseArgs, info, success, fail } from "../common";

async function main() {
  const args = parseArgs();
  const port = args.extra["port"] || process.env.MNM_API_PORT || "3080";
  const baseUrl = `http://localhost:${port}`;

  console.log("🧪 MnM Quote API Test");
  console.log(`   API: ${baseUrl}\n`);

  // 1. Health check
  try {
    const resp = await fetch(`${baseUrl}/health`);
    if (!resp.ok) fail(`/health returned ${resp.status}`);
    info("✅ /health OK");
  } catch (err: any) {
    fail(`API not reachable at ${baseUrl} — is it running?`, err.message);
  }

  // 2. List pools
  let pools: any[] = [];
  try {
    const resp = await fetch(`${baseUrl}/pools`);
    if (!resp.ok) fail(`/pools returned ${resp.status}`);
    pools = await resp.json();
    info(`✅ /pools returned ${pools.length} pool(s)`);
  } catch (err: any) {
    fail("/pools failed", err.message);
  }

  if (pools.length === 0) {
    info("No pools found — skipping quote test");
    success("API is running but no pools to test against");
    return;
  }

  // 3. Get quote for first pool
  const pool = pools[0];
  const poolAddr = args.extra["pool"] || pool.address;
  const inputMint = pool.tokenMintX;
  const outputMint = pool.tokenMintY;
  const amount = 1000;

  try {
    const url = `${baseUrl}/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&pool=${poolAddr}`;
    info(`Testing /quote: ${amount} of ${inputMint.slice(0, 8)}... → ${outputMint.slice(0, 8)}...`);
    const resp = await fetch(url);
    if (!resp.ok) {
      const body = await resp.text();
      fail(`/quote returned ${resp.status}: ${body}`);
    }
    const quote = await resp.json();
    info(`   inAmount:    ${quote.inAmount}`);
    info(`   outAmount:   ${quote.outAmount}`);
    info(`   feeAmount:   ${quote.feeAmount}`);
    info(`   feePct:      ${quote.feePct}`);
    info(`   activeBin:   ${quote.activeBinAfter}`);
    info(`   noLiquidity: ${quote.notEnoughLiquidity}`);

    if (parseInt(quote.outAmount) <= 0 && !quote.notEnoughLiquidity) {
      fail("Quote returned 0 output without notEnoughLiquidity flag");
    }

    info("✅ /quote response valid");
  } catch (err: any) {
    if (err.message?.includes("Quote returned")) throw err;
    fail("/quote failed", err.message);
  }

  // 4. Get swap instruction
  try {
    const url = `${baseUrl}/swap?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&pool=${poolAddr}&slippageBps=100`;
    const resp = await fetch(url);
    if (!resp.ok) {
      const body = await resp.text();
      fail(`/swap returned ${resp.status}: ${body}`);
    }
    const swap = await resp.json();
    if (!swap.swapInstruction) fail("/swap missing swapInstruction");
    if (!swap.callerFillIndices) fail("/swap missing callerFillIndices");
    info(`✅ /swap returned instruction with ${swap.swapInstruction.accounts.length} accounts`);
    info(`   Caller fill indices: ${swap.callerFillIndices}`);
  } catch (err: any) {
    fail("/swap failed", err.message);
  }

  success("All quote API tests passed");
}

main().catch(err => fail("Unexpected error", err));
