#!/usr/bin/env npx ts-node
/**
 * Verify MnM quote API response matches Jupiter V6 format expectations.
 *
 * Jupiter V6 /quote response fields:
 *   inputMint, outputMint, inAmount, outAmount, otherAmountThreshold,
 *   swapMode, slippageBps, platformFee, priceImpactPct, routePlan, ...
 *
 * Our API doesn't need to match exactly (we're not pretending to BE Jupiter),
 * but aggregator adapters need specific fields. This validates compatibility.
 *
 * Usage:
 *   npx ts-node mainnet/cmd/aggregator/test-jupiter-format.ts
 *   npx ts-node mainnet/cmd/aggregator/test-jupiter-format.ts --port 3080
 */

import { parseArgs, info, success, fail } from "../common";

// Jupiter V6 quote response required fields
const JUPITER_REQUIRED_FIELDS = [
  "inputMint",
  "outputMint",
  "inAmount",
  "outAmount",
];

// Fields we provide that map to Jupiter concepts
const MNM_EXTRA_FIELDS = [
  "feeAmount",
  "feePct",
  "notEnoughLiquidity",
  "activeBinAfter",
  "pool",
  "priceImpactPct",
];

async function main() {
  const args = parseArgs();
  const port = args.extra["port"] || process.env.MNM_API_PORT || "3080";
  const baseUrl = `http://localhost:${port}`;

  console.log("🪐 Jupiter V6 Format Compatibility Check");
  console.log(`   API: ${baseUrl}\n`);

  // Get pools first
  let pools: any[];
  try {
    const resp = await fetch(`${baseUrl}/pools`);
    pools = await resp.json();
    if (pools.length === 0) {
      info("No pools available — cannot test format");
      return;
    }
  } catch {
    fail(`API not reachable at ${baseUrl}`);
    return;
  }

  const pool = pools[0];
  const url = `${baseUrl}/quote?inputMint=${pool.tokenMintX}&outputMint=${pool.tokenMintY}&amount=1000&pool=${pool.address}`;

  let quote: any;
  try {
    const resp = await fetch(url);
    quote = await resp.json();
  } catch (err: any) {
    fail("Failed to get quote", err.message);
    return;
  }

  // Check Jupiter-compatible fields
  let issues = 0;

  for (const field of JUPITER_REQUIRED_FIELDS) {
    if (quote[field] !== undefined) {
      info(`✅ ${field}: ${quote[field]}`);
    } else {
      console.error(`❌ Missing Jupiter field: ${field}`);
      issues++;
    }
  }

  // Check our extra fields
  for (const field of MNM_EXTRA_FIELDS) {
    if (quote[field] !== undefined) {
      info(`✅ ${field}: ${quote[field]}`);
    } else {
      info(`⚠️  Missing field: ${field} (non-critical)`);
    }
  }

  // Type checks
  if (typeof quote.inAmount === "string") {
    info("✅ inAmount is string (Jupiter-compatible)");
  } else {
    console.error("❌ inAmount should be string, got " + typeof quote.inAmount);
    issues++;
  }

  if (typeof quote.outAmount === "string") {
    info("✅ outAmount is string (Jupiter-compatible)");
  } else {
    console.error("❌ outAmount should be string, got " + typeof quote.outAmount);
    issues++;
  }

  // Check swap endpoint format
  try {
    const swapUrl = `${baseUrl}/swap?inputMint=${pool.tokenMintX}&outputMint=${pool.tokenMintY}&amount=1000&pool=${pool.address}`;
    const resp = await fetch(swapUrl);
    const swap = await resp.json();

    if (swap.swapInstruction) {
      const ix = swap.swapInstruction;
      if (ix.programId) info("✅ swapInstruction.programId present");
      else { console.error("❌ Missing programId in swap instruction"); issues++; }
      if (ix.accounts && Array.isArray(ix.accounts)) info(`✅ swapInstruction.accounts: ${ix.accounts.length} accounts`);
      else { console.error("❌ Missing/invalid accounts in swap instruction"); issues++; }
      if (ix.data) info("✅ swapInstruction.data present (base64)");
      else { console.error("❌ Missing data in swap instruction"); issues++; }
    } else {
      console.error("❌ /swap missing swapInstruction");
      issues++;
    }

    if (swap.callerFillIndices) {
      info(`✅ callerFillIndices: [${swap.callerFillIndices}]`);
    }
  } catch (err: any) {
    fail("/swap format check failed", err.message);
  }

  console.log();
  if (issues === 0) {
    success("All Jupiter V6 format checks passed");
  } else {
    console.error(`\n⚠️  ${issues} format issue(s) found`);
    process.exit(1);
  }
}

main().catch(err => fail("Unexpected error", err));
