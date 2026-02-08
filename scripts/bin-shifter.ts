/**
 * Velocity AMM — Automated Bin Shifting Bot
 *
 * Monitors a pool's active bin and automatically shifts LP positions
 * to follow price movements (Maverick-style dynamic rebalancing).
 *
 * Modes:
 *   right  — Follow price upward (shift lowest bins up when activeBinId increases)
 *   left   — Follow price downward (shift highest bins down when activeBinId decreases)
 *   both   — Follow price in either direction
 *   static — Monitor only, log changes without shifting
 *
 * Usage:
 *   npx ts-node scripts/bin-shifter.ts \
 *     --pool <POOL_PUBKEY> \
 *     --lower-bin <POSITION_LOWER_BIN_ID> \
 *     --mode both \
 *     --poll-interval 2000 \
 *     --dry-run
 */

import {
  AnchorProvider,
  BN,
  Wallet,
} from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  PublicKey,
} from "@solana/web3.js";
import * as fs from "fs";
import * as path from "path";

import { VelocityClient } from "../sdk/src/client";
import { binIdToBinArrayIndex } from "../sdk/src/pda";
import { BINS_PER_ARRAY } from "../sdk/src/constants";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type ShiftMode = "right" | "left" | "both" | "static";

interface Config {
  pool: PublicKey;
  positionLowerBinId: number;
  mode: ShiftMode;
  pollIntervalMs: number;
  dryRun: boolean;
  rpcUrl: string;
}

// ---------------------------------------------------------------------------
// CLI Argument Parsing
// ---------------------------------------------------------------------------

function parseArgs(): Config {
  const args = process.argv.slice(2);
  let pool: string | undefined;
  let lowerBin: number | undefined;
  let mode: ShiftMode = "both";
  let pollIntervalMs = 2000;
  let dryRun = false;
  let rpcUrl = process.env.RPC_URL || "https://api.devnet.solana.com";

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--pool":
        pool = args[++i];
        break;
      case "--lower-bin":
        lowerBin = parseInt(args[++i], 10);
        break;
      case "--mode":
        mode = args[++i] as ShiftMode;
        if (!["right", "left", "both", "static"].includes(mode)) {
          console.error(`Invalid mode: ${mode}. Use right|left|both|static`);
          process.exit(1);
        }
        break;
      case "--poll-interval":
        pollIntervalMs = parseInt(args[++i], 10);
        break;
      case "--dry-run":
        dryRun = true;
        break;
      case "--rpc":
        rpcUrl = args[++i];
        break;
      case "--help":
        printUsage();
        process.exit(0);
      default:
        console.error(`Unknown arg: ${args[i]}`);
        printUsage();
        process.exit(1);
    }
  }

  // Also check env vars as fallback
  pool = pool || process.env.POOL;
  if (lowerBin === undefined && process.env.POSITION_LOWER_BIN) {
    lowerBin = parseInt(process.env.POSITION_LOWER_BIN, 10);
  }
  if (process.env.MODE) mode = process.env.MODE as ShiftMode;
  if (process.env.POLL_INTERVAL_MS) pollIntervalMs = parseInt(process.env.POLL_INTERVAL_MS, 10);
  if (process.env.DRY_RUN === "true") dryRun = true;

  if (!pool) {
    console.error("Error: --pool is required");
    printUsage();
    process.exit(1);
  }
  if (lowerBin === undefined || isNaN(lowerBin)) {
    console.error("Error: --lower-bin is required");
    printUsage();
    process.exit(1);
  }

  return {
    pool: new PublicKey(pool),
    positionLowerBinId: lowerBin,
    mode,
    pollIntervalMs,
    dryRun,
    rpcUrl,
  };
}

function printUsage() {
  console.log(`
Usage: npx ts-node scripts/bin-shifter.ts [options]

Options:
  --pool <PUBKEY>       Pool public key (required)
  --lower-bin <ID>      Position's lower bin ID (required)
  --mode <MODE>         Shift mode: right|left|both|static (default: both)
  --poll-interval <MS>  Poll interval in ms (default: 2000)
  --dry-run             Log shifts without executing
  --rpc <URL>           RPC endpoint (default: devnet)
  --help                Show this help

Env vars: POOL, POSITION_LOWER_BIN, MODE, POLL_INTERVAL_MS, DRY_RUN, RPC_URL
`);
}

// ---------------------------------------------------------------------------
// Core: Bin Shifting Logic
// ---------------------------------------------------------------------------

/**
 * Compute which bins to shift given an active bin delta and current position state.
 *
 * For mode "right" (price went up by delta):
 *   Shift the `delta` lowest occupied bins to the `delta` highest empty bins.
 *
 * For mode "left" (price went down by |delta|):
 *   Shift the `delta` highest occupied bins to the `delta` lowest empty bins.
 *
 * All bins must stay within the same BinArray (64-bin window).
 */
function computeShift(
  liquidityShares: BN[],
  positionLowerBinId: number,
  activeBinDelta: number,
  mode: ShiftMode
): { srcBins: number[]; dstBins: number[]; amounts: BN[] } | null {
  const absDelta = Math.abs(activeBinDelta);
  const direction = activeBinDelta > 0 ? "right" : "left";

  // Check if mode allows this shift direction
  if (mode === "static") return null;
  if (mode === "right" && direction !== "right") return null;
  if (mode === "left" && direction !== "left") return null;

  // Build list of occupied bins (global bin IDs) with their share amounts
  const occupied: { binId: number; shares: BN; index: number }[] = [];
  for (let i = 0; i < liquidityShares.length; i++) {
    if (!liquidityShares[i].isZero()) {
      occupied.push({
        binId: positionLowerBinId + i,
        shares: liquidityShares[i],
        index: i,
      });
    }
  }

  if (occupied.length === 0) return null;

  // Sort by binId
  occupied.sort((a, b) => a.binId - b.binId);

  const srcBins: number[] = [];
  const dstBins: number[] = [];
  const amounts: BN[] = [];

  // Determine the BinArray boundaries for the position
  const arrayIndex = binIdToBinArrayIndex(positionLowerBinId);
  const arrayLower = arrayIndex * BINS_PER_ARRAY;
  const arrayUpper = arrayLower + BINS_PER_ARRAY - 1;

  if (direction === "right") {
    // Shift lowest occupied bins upward
    const binsToShift = Math.min(absDelta, occupied.length);
    for (let i = 0; i < binsToShift; i++) {
      const src = occupied[i];
      // Destination: shift by activeBinDelta
      const dst = src.binId + activeBinDelta;

      // Clamp to BinArray bounds
      if (dst > arrayUpper) {
        console.warn(
          `  [WARN] Destination bin ${dst} exceeds BinArray boundary ${arrayUpper}. ` +
          `Cross-array shifting not supported in V1, skipping.`
        );
        continue;
      }

      // Skip if destination already occupied
      const dstIdx = dst - positionLowerBinId;
      if (dstIdx >= 0 && dstIdx < liquidityShares.length && !liquidityShares[dstIdx].isZero()) {
        continue;
      }

      srcBins.push(src.binId);
      dstBins.push(dst);
      amounts.push(src.shares);
    }
  } else {
    // Shift highest occupied bins downward
    const binsToShift = Math.min(absDelta, occupied.length);
    for (let i = 0; i < binsToShift; i++) {
      const src = occupied[occupied.length - 1 - i];
      // Destination: shift by activeBinDelta (negative)
      const dst = src.binId + activeBinDelta;

      // Clamp to BinArray bounds
      if (dst < arrayLower) {
        console.warn(
          `  [WARN] Destination bin ${dst} below BinArray boundary ${arrayLower}. ` +
          `Cross-array shifting not supported in V1, skipping.`
        );
        continue;
      }

      // Skip if destination already occupied
      const dstIdx = dst - positionLowerBinId;
      if (dstIdx >= 0 && dstIdx < liquidityShares.length && !liquidityShares[dstIdx].isZero()) {
        continue;
      }

      srcBins.push(src.binId);
      dstBins.push(dst);
      amounts.push(src.shares);
    }
  }

  if (srcBins.length === 0) return null;

  return { srcBins, dstBins, amounts };
}

// ---------------------------------------------------------------------------
// Main Loop
// ---------------------------------------------------------------------------

async function main() {
  const config = parseArgs();

  // Load wallet — from WALLET_KEYPAIR env var (JSON array) or local file
  const secretKey = process.env.WALLET_KEYPAIR
    ? JSON.parse(process.env.WALLET_KEYPAIR)
    : JSON.parse(
        fs.readFileSync(
          path.join(process.env.HOME || "~", ".config/solana/id.json"),
          "utf-8"
        )
      );
  const wallet = Keypair.fromSecretKey(Uint8Array.from(secretKey));

  const connection = new Connection(config.rpcUrl, "confirmed");
  const provider = new AnchorProvider(
    connection,
    new Wallet(wallet),
    { commitment: "confirmed" }
  );
  const client = new VelocityClient(provider);

  console.log("=== Velocity Bin Shifter ===");
  console.log(`Pool:          ${config.pool.toBase58()}`);
  console.log(`Position:      lowerBinId=${config.positionLowerBinId}`);
  console.log(`Mode:          ${config.mode}`);
  console.log(`Poll interval: ${config.pollIntervalMs}ms`);
  console.log(`Dry run:       ${config.dryRun}`);
  console.log(`Wallet:        ${wallet.publicKey.toBase58()}`);
  console.log("");

  // Fetch initial state
  let poolState = await client.fetchPool(config.pool);
  let lastActiveBinId = poolState.activeBinId;
  console.log(`Initial activeBinId: ${lastActiveBinId}`);

  // Fetch position to verify it exists
  const position = await client.fetchPositionByParams(
    config.pool,
    wallet.publicKey,
    config.positionLowerBinId
  );
  const occupiedCount = position.liquidityShares.filter(
    (s: BN) => !s.isZero()
  ).length;
  console.log(
    `Position: bins ${position.lowerBinId}-${position.upperBinId}, ` +
    `${occupiedCount} occupied bins`
  );
  console.log("\nMonitoring...\n");

  // Track current shares (updated after each shift)
  let currentShares = position.liquidityShares.slice();

  let shiftCount = 0;

  // Poll loop
  const poll = async () => {
    try {
      poolState = await client.fetchPool(config.pool);
      const currentActiveBin = poolState.activeBinId;

      if (currentActiveBin !== lastActiveBinId) {
        const delta = currentActiveBin - lastActiveBinId;
        const direction = delta > 0 ? "UP" : "DOWN";
        const ts = new Date().toISOString();
        console.log(
          `[${ts}] Active bin changed: ${lastActiveBinId} -> ${currentActiveBin} (${direction} by ${Math.abs(delta)})`
        );

        // Check for BinArray boundary crossing
        const oldArrayIdx = binIdToBinArrayIndex(lastActiveBinId);
        const newArrayIdx = binIdToBinArrayIndex(currentActiveBin);
        if (oldArrayIdx !== newArrayIdx) {
          console.warn(
            `  [WARN] Active bin crossed BinArray boundary ` +
            `(array ${oldArrayIdx} -> ${newArrayIdx}). ` +
            `Cross-array shifting requires remove+add, skipping.`
          );
          lastActiveBinId = currentActiveBin;
          return;
        }

        // Compute shift
        const shift = computeShift(
          currentShares,
          config.positionLowerBinId,
          delta,
          config.mode
        );

        if (shift === null) {
          console.log(`  No shift needed (mode=${config.mode}, no eligible bins)`);
        } else {
          console.log(
            `  Shifting ${shift.srcBins.length} bin(s): ` +
            `[${shift.srcBins.join(",")}] -> [${shift.dstBins.join(",")}]`
          );

          if (config.dryRun) {
            console.log("  [DRY RUN] Skipping on-chain execution");
          } else {
            try {
              const binArrayIndex = binIdToBinArrayIndex(config.positionLowerBinId);
              const txSig = await client.moveLiquidity(
                config.pool,
                binArrayIndex,
                config.positionLowerBinId,
                shift.srcBins,
                shift.dstBins,
                shift.amounts
              );
              shiftCount++;
              console.log(`  TX: ${txSig}`);
              console.log(
                `  Explorer: https://explorer.solana.com/tx/${txSig}?cluster=devnet`
              );

              // Refresh position shares after successful shift
              const updatedPosition = await client.fetchPositionByParams(
                config.pool,
                wallet.publicKey,
                config.positionLowerBinId
              );
              currentShares = updatedPosition.liquidityShares.slice();

              const newOccupied = currentShares.filter(
                (s: BN) => !s.isZero()
              ).length;
              console.log(`  Position now: ${newOccupied} occupied bins`);
            } catch (err: any) {
              console.error(
                `  [ERROR] moveLiquidity failed: ${err.message || err}`
              );
            }
          }
        }

        lastActiveBinId = currentActiveBin;
      }
    } catch (err: any) {
      console.error(`[POLL ERROR] ${err.message || err}`);
    }
  };

  // Run the poll loop
  const interval = setInterval(poll, config.pollIntervalMs);

  // Graceful shutdown
  const shutdown = () => {
    console.log(`\nShutting down. Total shifts executed: ${shiftCount}`);
    clearInterval(interval);
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
