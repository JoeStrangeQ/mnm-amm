#!/usr/bin/env npx ts-node
/**
 * MnM DLMM — Crank Shift Keeper Bot
 *
 * Monitors pool active bin changes and cranks shift-eligible positions.
 * Uses Jito bundles for MEV protection.
 *
 * Usage:
 *   npx tsx crank/keeper.ts <pool-address> [--interval 2000] [--dry-run]
 */

import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  ComputeBudgetProgram,
  SystemProgram,
} from "@solana/web3.js";
import { AnchorProvider, Program, Wallet, BN } from "@coral-xyz/anchor";
import * as fs from "fs";

// ─── Config ───────────────────────────────────────────────────────────
const RPC = process.env.RPC_URL ||
  "https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea";
const PROGRAM_ID = new PublicKey(
  "MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5"
);
const JITO_TIP_ACCOUNT = new PublicKey(
  "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5"
);
const JITO_BLOCK_ENGINE = "https://mainnet.block-engine.jito.wtf";
const DEFAULT_WALLET_PATH = process.env.WALLET_PATH || `${process.env.HOME}/.config/solana/mnm-mainnet/deploy-authority.json`;
const DEFAULT_INTERVAL_MS = 2000;
const JITO_TIP_LAMPORTS = 2500; // 0.0000025 SOL per bundle
const MAX_CRANKS_PER_TX = 6;

const DISC_SIZE = 8;
const POSITION_V2_SIZE = DISC_SIZE + 3816;

// Position struct offsets (after 8-byte discriminator)
const POS_OWNER_OFFSET = DISC_SIZE + 0;
const POS_POOL_OFFSET = DISC_SIZE + 32;
const POS_LOWER_BIN_OFFSET = DISC_SIZE + 64;
const POS_UPPER_BIN_OFFSET = DISC_SIZE + 68;
const POS_SHIFT_MODE_OFFSET = DISC_SIZE + 3161;
const POS_CENTER_BIN_OFFSET = DISC_SIZE + 3808;

// Pool struct offsets
const POOL_ACTIVE_BIN_OFFSET = DISC_SIZE + 160;
const POOL_SHIFT_ENABLED_OFFSET = DISC_SIZE + 248;
const POOL_MAX_SHIFT_BINS_OFFSET = DISC_SIZE + 250;

interface ShiftCandidate {
  address: PublicKey;
  owner: PublicKey;
  lowerBinId: number;
  upperBinId: number;
  centerBinId: number;
  shiftMode: number;
  drift: number;
  srcArrayIndex: number;
  dstArrayIndex: number;
}

function loadKeypair(path: string): Keypair {
  // Support KEEPER_PRIVATE_KEY env var (JSON array) for Railway/Docker
  const envKey = process.env.KEEPER_PRIVATE_KEY;
  if (envKey) {
    const raw = JSON.parse(envKey);
    return Keypair.fromSecretKey(Uint8Array.from(raw));
  }
  const raw = JSON.parse(fs.readFileSync(path, "utf-8"));
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function binIdToBinArrayIndex(binId: number): number {
  return Math.floor(binId / 64);
}

function getBinArrayPDA(pool: PublicKey, index: number): PublicKey {
  const buf = Buffer.alloc(4);
  buf.writeInt32LE(index);
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("bin_array"), pool.toBuffer(), buf],
    PROGRAM_ID
  );
  return pda;
}

function getTickMapPDA(pool: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("tick_map"), pool.toBuffer()],
    PROGRAM_ID
  );
  return pda;
}

async function findShiftCandidates(
  conn: Connection,
  pool: PublicKey,
  activeBinId: number,
  maxShiftBins: number
): Promise<ShiftCandidate[]> {
  // Find all v2 positions for this pool with non-zero shift mode
  const accounts = await conn.getProgramAccounts(PROGRAM_ID, {
    filters: [
      { dataSize: POSITION_V2_SIZE },
      { memcmp: { offset: POS_POOL_OFFSET, bytes: pool.toBase58() } },
    ],
  });

  const candidates: ShiftCandidate[] = [];

  for (const { pubkey, account } of accounts) {
    const data = account.data;
    const shiftMode = data.readUInt8(POS_SHIFT_MODE_OFFSET);
    if (shiftMode === 0) continue;

    const centerBinId = data.readInt32LE(POS_CENTER_BIN_OFFSET);
    const drift = activeBinId - centerBinId;
    if (drift === 0) continue;

    // Direction filter
    if (shiftMode === 1 && drift < 0) continue; // right only
    if (shiftMode === 2 && drift > 0) continue; // left only

    const owner = new PublicKey(data.subarray(POS_OWNER_OFFSET, POS_OWNER_OFFSET + 32));
    const lowerBinId = data.readInt32LE(POS_LOWER_BIN_OFFSET);
    const upperBinId = data.readInt32LE(POS_UPPER_BIN_OFFSET);

    const clampedDrift = Math.max(-maxShiftBins, Math.min(maxShiftBins, drift));
    const newCenter = centerBinId + clampedDrift;

    // Compute source and destination array indices
    const srcArrayIndex = binIdToBinArrayIndex(lowerBinId);
    const halfWidth = Math.floor((upperBinId - lowerBinId) / 2);
    const newLower = newCenter - halfWidth;
    const newUpper = newCenter + halfWidth;
    const dstLoIdx = binIdToBinArrayIndex(newLower);
    const dstHiIdx = binIdToBinArrayIndex(newUpper);
    // Use whichever destination index differs from source (if any)
    const dstArrayIndex = dstLoIdx !== srcArrayIndex ? dstLoIdx : dstHiIdx;

    candidates.push({
      address: pubkey,
      owner,
      lowerBinId,
      upperBinId,
      centerBinId,
      shiftMode,
      drift: clampedDrift,
      srcArrayIndex,
      dstArrayIndex,
    });
  }

  // Sort by |drift| descending — largest drift first
  candidates.sort((a, b) => Math.abs(b.drift) - Math.abs(a.drift));
  return candidates;
}

// Pool struct offsets for token mints and vaults
const POOL_MINT_Y_OFFSET = DISC_SIZE + 64;
const POOL_VAULT_Y_OFFSET = DISC_SIZE + 128;
const POOL_TOKEN_PROGRAM_Y_OFFSET = DISC_SIZE + 304;

function buildCrankShiftIx(
  pool: PublicKey,
  poolData: Buffer,
  candidate: ShiftCandidate,
  cranker: PublicKey,
  crankerTokenY: PublicKey
) {
  const tickMap = getTickMapPDA(pool);
  // Single bin_array — same-array shifts (1-bin clamp means src==dst almost always)
  const binArray = getBinArrayPDA(pool, candidate.srcArrayIndex);

  // Read pool accounts from data
  const tokenMintY = new PublicKey(poolData.subarray(POOL_MINT_Y_OFFSET, POOL_MINT_Y_OFFSET + 32));
  const tokenVaultY = new PublicKey(poolData.subarray(POOL_VAULT_Y_OFFSET, POOL_VAULT_Y_OFFSET + 32));
  const tokenProgramY = new PublicKey(poolData.subarray(POOL_TOKEN_PROGRAM_Y_OFFSET, POOL_TOKEN_PROGRAM_Y_OFFSET + 32));

  // Discriminator for crank_shift: sha256("global:crank_shift")[0..8]
  const crypto = require("crypto");
  const disc = crypto
    .createHash("sha256")
    .update("global:crank_shift")
    .digest()
    .subarray(0, 8);

  const keys = [
    { pubkey: pool, isSigner: false, isWritable: true },
    { pubkey: candidate.address, isSigner: false, isWritable: true },
    { pubkey: binArray, isSigner: false, isWritable: true },
    { pubkey: tickMap, isSigner: false, isWritable: true },
    { pubkey: tokenMintY, isSigner: false, isWritable: false },
    { pubkey: tokenVaultY, isSigner: false, isWritable: true },
    { pubkey: crankerTokenY, isSigner: false, isWritable: true },
    { pubkey: tokenProgramY, isSigner: false, isWritable: false },
    { pubkey: cranker, isSigner: true, isWritable: false },
  ];

  // Cross-array: pass destination bin_array in remaining accounts
  if (candidate.srcArrayIndex !== candidate.dstArrayIndex) {
    const dstBinArray = getBinArrayPDA(pool, candidate.dstArrayIndex);
    keys.push({ pubkey: dstBinArray, isSigner: false, isWritable: true });
  }

  return {
    programId: PROGRAM_ID,
    keys,
    data: disc,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const poolAddress = process.env.POOL_ADDRESS || args.find((a) => !a.startsWith("--"));
  const dryRun = args.includes("--dry-run");
  const intervalIdx = args.indexOf("--interval");
  const intervalMs =
    intervalIdx >= 0 ? parseInt(args[intervalIdx + 1]) : DEFAULT_INTERVAL_MS;

  if (!poolAddress) {
    console.error(
      "Usage: npx tsx crank/keeper.ts <pool-address> [--interval 2000] [--dry-run]"
    );
    process.exit(1);
  }

  const pool = new PublicKey(poolAddress);
  const keypair = loadKeypair(DEFAULT_WALLET_PATH);
  const connection = new Connection(RPC, "confirmed");

  // Derive cranker's token Y ATA
  const { getAssociatedTokenAddressSync } = require("@solana/spl-token");

  console.log(`🔧 MnM Crank Shift Keeper`);
  console.log(`   Pool: ${pool.toBase58()}`);
  console.log(`   Cranker: ${keypair.publicKey.toBase58()}`);
  console.log(`   Interval: ${intervalMs}ms`);
  console.log(`   Dry run: ${dryRun}`);
  console.log(`   Jito tip: ${JITO_TIP_LAMPORTS} lamports`);
  console.log(``);

  let lastActiveBin: number | null = null;
  let totalCranks = 0;
  let totalBundles = 0;
  let poolData: Buffer | null = null;
  let crankerTokenY: PublicKey | null = null;

  // Main loop
  while (true) {
    try {
      // Read pool state
      const poolAcct = await connection.getAccountInfo(pool);
      if (!poolAcct) {
        console.error("Pool not found");
        break;
      }

      poolData = poolAcct.data as Buffer;
      const activeBinId = poolData.readInt32LE(POOL_ACTIVE_BIN_OFFSET);
      const shiftEnabled = poolData.readUInt8(POOL_SHIFT_ENABLED_OFFSET);
      const maxShiftBins = poolData.readUInt8(POOL_MAX_SHIFT_BINS_OFFSET);

      // Derive cranker token Y ATA on first run
      if (!crankerTokenY) {
        const tokenMintY = new PublicKey(poolData.subarray(POOL_MINT_Y_OFFSET, POOL_MINT_Y_OFFSET + 32));
        crankerTokenY = getAssociatedTokenAddressSync(tokenMintY, keypair.publicKey);
        console.log(`   Cranker token Y: ${crankerTokenY.toBase58()}`);
      }

      if (!shiftEnabled) {
        console.log(`⏸  Shift not enabled on pool. Waiting...`);
        await sleep(intervalMs * 5);
        continue;
      }

      if (lastActiveBin !== null && activeBinId === lastActiveBin) {
        // No bin change — still check for positions with existing drift
      }

      lastActiveBin = activeBinId;

      // Find candidates
      const candidates = await findShiftCandidates(
        connection,
        pool,
        activeBinId,
        maxShiftBins || 4
      );

      if (candidates.length === 0) {
        process.stdout.write(".");
        await sleep(intervalMs);
        continue;
      }

      console.log(
        `\n🎯 ${candidates.length} positions need shifting (active bin: ${activeBinId})`
      );

      // Batch candidates into transactions
      for (let i = 0; i < candidates.length; i += MAX_CRANKS_PER_TX) {
        const batch = candidates.slice(i, i + MAX_CRANKS_PER_TX);

        console.log(
          `   Batch: ${batch.length} positions (drift: ${batch.map((c) => c.drift).join(", ")})`
        );

        if (dryRun) {
          for (const c of batch) {
            console.log(
              `   [DRY] Would crank ${c.address.toBase58().slice(0, 8)}... drift=${c.drift}`
            );
          }
          continue;
        }

        try {
          const tx = new Transaction();
          tx.add(
            ComputeBudgetProgram.setComputeUnitLimit({
              units: 80_000 * batch.length,
            })
          );
          tx.add(
            ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1000 })
          );

          for (const candidate of batch) {
            const ix = buildCrankShiftIx(pool, poolData!, candidate, keypair.publicKey, crankerTokenY!);
            if (!ix) continue; // skip cross-array
            tx.add(ix);
          }

          const useJito = !process.argv.includes("--no-jito");

          if (useJito) {
            // Add Jito tip
            tx.add(
              SystemProgram.transfer({
                fromPubkey: keypair.publicKey,
                toPubkey: JITO_TIP_ACCOUNT,
                lamports: JITO_TIP_LAMPORTS,
              })
            );
          }

          const { blockhash } = await connection.getLatestBlockhash();
          tx.recentBlockhash = blockhash;
          tx.feePayer = keypair.publicKey;
          tx.sign(keypair);

          if (useJito) {
            // Send via Jito
            const serialized = tx.serialize();
            const b64 = serialized.toString("base64");

            const resp = await fetch(
              `${JITO_BLOCK_ENGINE}/api/v1/bundles`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  jsonrpc: "2.0",
                  id: 1,
                  method: "sendBundle",
                  params: [[b64]],
                }),
              }
            );

            const result = await resp.json();
            if (result.error) {
              console.error(`   ❌ Jito error: ${JSON.stringify(result.error)}`);
            } else {
              totalBundles++;
              totalCranks += batch.length;
              console.log(
                `   ✅ Bundle sent: ${result.result} (${batch.length} cranks, total: ${totalCranks})`
              );
            }
          } else {
            // Send via regular RPC
            const sig = await connection.sendRawTransaction(tx.serialize(), {
              skipPreflight: false,
              maxRetries: 3,
            });
            totalBundles++;
            totalCranks += batch.length;
            console.log(
              `   ✅ TX sent: ${sig} (${batch.length} cranks, total: ${totalCranks})`
            );
          }
        } catch (err: any) {
          console.error(`   ❌ TX error: ${err.message}`);
        }
      }
    } catch (err: any) {
      console.error(`Loop error: ${err.message}`);
    }

    await sleep(intervalMs);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main().catch(console.error);
