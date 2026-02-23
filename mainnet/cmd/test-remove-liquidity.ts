#!/usr/bin/env npx ts-node
/**
 * Remove liquidity from a MnM pool position on mainnet.
 *
 * Usage:
 *   npx ts-node mainnet/cmd/test-remove-liquidity.ts \
 *     --pool <address> --lower-bin -1003
 *   npx ts-node mainnet/cmd/test-remove-liquidity.ts --dry-run --pool <address> --lower-bin -1003
 *
 * Args:
 *   --pool        Pool address (required)
 *   --lower-bin   Position lower bin ID (required — identifies the position)
 *   --shares      Comma-separated share amounts per bin (default: remove all)
 *   --dry-run     Simulate only
 */

import { PublicKey } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { MnmClient } from "../../sdk/src/client";
import { getPositionAddress, getBinArrayAddress } from "../../sdk/src/pda";
import {
  parseArgs, createProvider, loadKeypair, PROGRAM_ID,
  info, success, fail, dryRunMsg,
} from "./common";

const BINS_PER_ARRAY = 64;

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

    // Gather active bins and their shares
    // Position has liquidityShares[] which is the combined x+y per bin
    // (or separate liquidityX/liquidityY in newer SDK versions)
    const binIds: number[] = [];
    const amounts: BN[] = [];
    const rawPos = position as any;
    for (let i = 0; i <= position.upperBinId - position.lowerBinId; i++) {
      let totalShares: BN;
      if (rawPos.liquidityX && rawPos.liquidityY) {
        const lx = new BN(rawPos.liquidityX[i]?.toString() || "0");
        const ly = new BN(rawPos.liquidityY[i]?.toString() || "0");
        totalShares = lx.add(ly);
      } else {
        totalShares = new BN(position.liquidityShares[i]?.toString() || "0");
      }
      if (!totalShares.isZero()) {
        binIds.push(position.lowerBinId + i);
        if (args.extra["shares"]) {
          const shareVals = args.extra["shares"].split(",");
          amounts.push(new BN(shareVals[binIds.length - 1]?.trim() || "0"));
        } else {
          amounts.push(totalShares); // Remove all
        }
      }
    }

    info(`Active bins: ${binIds.length} bins with liquidity`);
    info(`Bin IDs: ${binIds.join(", ")}`);
    const totalShares = amounts.reduce((s, v) => s.add(v), new BN(0));
    info(`Total shares to remove: ${totalShares.toString()}`);

    if (args.dryRun) {
      success("Dry run complete");
      return;
    }

    // Determine bin array index
    const binArrayIndex = Math.floor(binIds[0] / BINS_PER_ARRAY);
    // Euclidean division for negative bin IDs
    const arrayIndex = binIds[0] >= 0
      ? Math.floor(binIds[0] / BINS_PER_ARRAY)
      : Math.ceil((binIds[0] + 1) / BINS_PER_ARRAY) - 1;

    // Get pool to find mints
    const pool = await client.fetchPool(poolAddress);
    const mintX = pool.tokenMintX;
    const mintY = pool.tokenMintY;

    // Get or create user token accounts
    const { getAssociatedTokenAddress } = await import("@solana/spl-token");
    const userTokenX = await getAssociatedTokenAddress(mintX, keypair.publicKey);
    const userTokenY = await getAssociatedTokenAddress(mintY, keypair.publicKey);

    info("Sending remove_liquidity transaction...");
    const sig = await client.removeLiquidity(
      poolAddress,
      arrayIndex,
      lowerBinId,
      binIds,
      amounts,
      userTokenX,
      userTokenY,
      mintX,
      mintY,
      TOKEN_PROGRAM_ID,
      TOKEN_PROGRAM_ID,
      { computeUnitLimit: 400_000, computeUnitPrice: 50_000 }
    );

    success("Liquidity removed!", sig);
  } catch (err: any) {
    fail("Remove liquidity failed", err.message || err);
  }
}

main().catch(err => fail("Unexpected error", err));
