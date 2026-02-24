#!/usr/bin/env npx ts-node
/**
 * MnM DLMM — Universal Crank Shift Keeper
 *
 * Discovers ALL MnM pools, monitors active bin changes, and cranks
 * shift-eligible positions across every pool. Single instance handles
 * the entire program.
 *
 * Usage:
 *   npx tsx crank/keeper.ts [--interval 2000] [--dry-run]
 *
 * Environment:
 *   RPC_URL             — Solana RPC endpoint
 *   KEEPER_PRIVATE_KEY   — JSON array of keypair bytes
 *   WALLET_PATH          — Path to keypair file (fallback)
 */

import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  ComputeBudgetProgram,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountInstruction, getAccount } from "@solana/spl-token";
import * as fs from "fs";
import * as crypto from "crypto";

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
const DEFAULT_INTERVAL_MS = 3000;
const JITO_TIP_LAMPORTS = 2500;

// Pool discovery interval (re-scan for new pools every N main loops)
const POOL_DISCOVERY_INTERVAL = 100; // ~5 min at 3s interval

// Account sizes
const DISC_SIZE = 8;
const POOL_DATA_SIZE = DISC_SIZE + 376;
const POSITION_V2_SIZE = DISC_SIZE + 3816;

// Pool struct offsets
const POOL_ACTIVE_BIN_OFFSET = DISC_SIZE + 160;
const POOL_SHIFT_ENABLED_OFFSET = DISC_SIZE + 248;
const POOL_MAX_SHIFT_BINS_OFFSET = DISC_SIZE + 250;
const POOL_MINT_X_OFFSET = DISC_SIZE + 32;
const POOL_MINT_Y_OFFSET = DISC_SIZE + 64;
const POOL_VAULT_Y_OFFSET = DISC_SIZE + 128;
const POOL_TOKEN_PROGRAM_Y_OFFSET = DISC_SIZE + 304;
const POOL_BIN_STEP_OFFSET = DISC_SIZE + 164;

// Position struct offsets
const POS_OWNER_OFFSET = DISC_SIZE + 0;
const POS_POOL_OFFSET = DISC_SIZE + 32;
const POS_LOWER_BIN_OFFSET = DISC_SIZE + 64;
const POS_UPPER_BIN_OFFSET = DISC_SIZE + 68;
const POS_SHIFT_MODE_OFFSET = DISC_SIZE + 3161;
const POS_CENTER_BIN_OFFSET = DISC_SIZE + 3808;

// Crank shift discriminator
const CRANK_DISC = crypto
  .createHash("sha256")
  .update("global:crank_shift")
  .digest()
  .subarray(0, 8);

interface PoolInfo {
  address: PublicKey;
  activeBinId: number;
  maxShiftBins: number;
  shiftEnabled: boolean;
  tokenMintY: PublicKey;
  tokenVaultY: PublicKey;
  tokenProgramY: PublicKey;
  data: Buffer;
}

interface ShiftCandidate {
  address: PublicKey;
  pool: PublicKey;
  owner: PublicKey;
  lowerBinId: number;
  upperBinId: number;
  centerBinId: number;
  shiftMode: number;
  drift: number;
  clampedDrift: number;
  srcArrayIndex: number;
  dstArrayIndex: number;
}

function loadKeypair(path: string): Keypair {
  const envKey = process.env.KEEPER_PRIVATE_KEY;
  if (envKey) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(envKey)));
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

// ─── Pool Discovery ──────────────────────────────────────────────────

async function discoverPools(conn: Connection): Promise<PoolInfo[]> {
  const accounts = await conn.getProgramAccounts(PROGRAM_ID, {
    filters: [{ dataSize: POOL_DATA_SIZE }],
  });

  const pools: PoolInfo[] = [];
  for (const { pubkey, account } of accounts) {
    const data = account.data as Buffer;
    const shiftEnabled = data.readUInt8(POOL_SHIFT_ENABLED_OFFSET);
    const activeBinId = data.readInt32LE(POOL_ACTIVE_BIN_OFFSET);
    const maxShiftBins = data.readUInt8(POOL_MAX_SHIFT_BINS_OFFSET);
    const tokenMintY = new PublicKey(data.subarray(POOL_MINT_Y_OFFSET, POOL_MINT_Y_OFFSET + 32));
    const tokenVaultY = new PublicKey(data.subarray(POOL_VAULT_Y_OFFSET, POOL_VAULT_Y_OFFSET + 32));
    const tokenProgramY = new PublicKey(data.subarray(POOL_TOKEN_PROGRAM_Y_OFFSET, POOL_TOKEN_PROGRAM_Y_OFFSET + 32));

    pools.push({
      address: pubkey,
      activeBinId,
      maxShiftBins: maxShiftBins || 1,
      shiftEnabled: shiftEnabled !== 0,
      tokenMintY,
      tokenVaultY,
      tokenProgramY,
      data,
    });
  }

  return pools;
}

// ─── Position Discovery ──────────────────────────────────────────────

async function findShiftCandidates(
  conn: Connection,
  pools: PoolInfo[]
): Promise<ShiftCandidate[]> {
  // Fetch ALL v2 positions in one RPC call
  const accounts = await conn.getProgramAccounts(PROGRAM_ID, {
    filters: [{ dataSize: POSITION_V2_SIZE }],
  });

  const poolMap = new Map(pools.map(p => [p.address.toBase58(), p]));
  const candidates: ShiftCandidate[] = [];

  for (const { pubkey, account } of accounts) {
    const data = account.data as Buffer;
    const shiftMode = data.readUInt8(POS_SHIFT_MODE_OFFSET);
    if (shiftMode === 0) continue;

    const poolKey = new PublicKey(data.subarray(POS_POOL_OFFSET, POS_POOL_OFFSET + 32));
    const pool = poolMap.get(poolKey.toBase58());
    if (!pool || !pool.shiftEnabled) continue;

    const centerBinId = data.readInt32LE(POS_CENTER_BIN_OFFSET);
    const drift = pool.activeBinId - centerBinId;
    if (drift === 0) continue;

    // Direction filter
    if (shiftMode === 1 && drift < 0) continue; // right only
    if (shiftMode === 2 && drift > 0) continue; // left only

    const owner = new PublicKey(data.subarray(POS_OWNER_OFFSET, POS_OWNER_OFFSET + 32));
    const lowerBinId = data.readInt32LE(POS_LOWER_BIN_OFFSET);
    const upperBinId = data.readInt32LE(POS_UPPER_BIN_OFFSET);

    const maxShift = pool.maxShiftBins;
    const clampedDrift = Math.max(-maxShift, Math.min(maxShift, drift));
    const newCenter = centerBinId + clampedDrift;

    const srcArrayIndex = binIdToBinArrayIndex(lowerBinId);
    // Approximate new lower bin for dst array calculation
    const width = upperBinId - lowerBinId;
    const newLower = newCenter - Math.floor(width / 2);
    const newUpper = newLower + width;
    const dstLoIdx = binIdToBinArrayIndex(newLower);
    const dstHiIdx = binIdToBinArrayIndex(newUpper);
    const dstArrayIndex = dstLoIdx !== srcArrayIndex ? dstLoIdx : dstHiIdx;

    candidates.push({
      address: pubkey,
      pool: poolKey,
      owner,
      lowerBinId,
      upperBinId,
      centerBinId,
      shiftMode,
      drift,
      clampedDrift,
      srcArrayIndex,
      dstArrayIndex,
    });
  }

  // Sort by |drift| descending — largest drift first
  candidates.sort((a, b) => Math.abs(b.drift) - Math.abs(a.drift));
  return candidates;
}

// ─── Instruction Builder ─────────────────────────────────────────────

function buildCrankShiftIx(
  poolInfo: PoolInfo,
  candidate: ShiftCandidate,
  cranker: PublicKey,
  crankerTokenY: PublicKey
): TransactionInstruction | null {
  const tickMap = getTickMapPDA(candidate.pool);
  const binArray = getBinArrayPDA(candidate.pool, candidate.srcArrayIndex);

  const keys = [
    { pubkey: candidate.pool, isSigner: false, isWritable: true },
    { pubkey: candidate.address, isSigner: false, isWritable: true },
    { pubkey: binArray, isSigner: false, isWritable: true },
    { pubkey: tickMap, isSigner: false, isWritable: true },
    { pubkey: poolInfo.tokenMintY, isSigner: false, isWritable: false },
    { pubkey: poolInfo.tokenVaultY, isSigner: false, isWritable: true },
    { pubkey: crankerTokenY, isSigner: false, isWritable: true },
    { pubkey: poolInfo.tokenProgramY, isSigner: false, isWritable: false },
    { pubkey: cranker, isSigner: true, isWritable: false },
  ];

  // Cross-array: pass destination bin_array in remaining accounts
  if (candidate.srcArrayIndex !== candidate.dstArrayIndex) {
    const dstBinArray = getBinArrayPDA(candidate.pool, candidate.dstArrayIndex);
    keys.push({ pubkey: dstBinArray, isSigner: false, isWritable: true });
  }

  return { programId: PROGRAM_ID, keys, data: CRANK_DISC };
}

// ─── ATA Helper ──────────────────────────────────────────────────────

async function ensureCrankerATA(
  conn: Connection,
  cranker: Keypair,
  mint: PublicKey
): Promise<PublicKey> {
  const ata = getAssociatedTokenAddressSync(mint, cranker.publicKey);
  try {
    await getAccount(conn, ata);
  } catch {
    // Create ATA
    const tx = new Transaction().add(
      createAssociatedTokenAccountInstruction(cranker.publicKey, ata, cranker.publicKey, mint)
    );
    const { blockhash } = await conn.getLatestBlockhash();
    tx.recentBlockhash = blockhash;
    tx.feePayer = cranker.publicKey;
    tx.sign(cranker);
    await conn.sendRawTransaction(tx.serialize());
    console.log(`   Created ATA for mint ${mint.toBase58().slice(0, 8)}...`);
  }
  return ata;
}

// ─── Main Loop ───────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const intervalIdx = args.indexOf("--interval");
  const intervalMs = intervalIdx >= 0 ? parseInt(args[intervalIdx + 1]) : DEFAULT_INTERVAL_MS;
  const useJito = !args.includes("--no-jito");

  const keypair = loadKeypair(DEFAULT_WALLET_PATH);
  const connection = new Connection(RPC, "confirmed");

  console.log(`🔧 MnM Universal Crank Shift Keeper`);
  console.log(`   Cranker: ${keypair.publicKey.toBase58()}`);
  console.log(`   Interval: ${intervalMs}ms`);
  console.log(`   Dry run: ${dryRun}`);
  console.log(`   Jito: ${useJito}`);
  console.log(``);

  // Cache: cranker ATAs per token mint
  const crankerATAs = new Map<string, PublicKey>();

  let pools: PoolInfo[] = [];
  let loopCount = 0;
  let totalCranks = 0;
  let totalBundles = 0;

  while (true) {
    try {
      // ── Pool discovery (periodic) ──
      if (loopCount % POOL_DISCOVERY_INTERVAL === 0) {
        pools = await discoverPools(connection);
        const shiftPools = pools.filter(p => p.shiftEnabled);
        console.log(`\n📡 Discovered ${pools.length} pools (${shiftPools.length} shift-enabled)`);
        for (const p of shiftPools) {
          console.log(`   ${p.address.toBase58().slice(0, 12)}... active=${p.activeBinId} maxShift=${p.maxShiftBins}`);
        }
      } else {
        // Quick refresh: just re-read active_bin_id for shift-enabled pools
        for (const pool of pools) {
          if (!pool.shiftEnabled) continue;
          const acct = await connection.getAccountInfo(pool.address);
          if (!acct) continue;
          pool.data = acct.data as Buffer;
          pool.activeBinId = pool.data.readInt32LE(POOL_ACTIVE_BIN_OFFSET);
          pool.maxShiftBins = pool.data.readUInt8(POOL_MAX_SHIFT_BINS_OFFSET) || 1;
        }
      }

      loopCount++;

      const shiftPools = pools.filter(p => p.shiftEnabled);
      if (shiftPools.length === 0) {
        if (loopCount % 20 === 0) console.log("⏸  No shift-enabled pools. Waiting...");
        await sleep(intervalMs * 5);
        continue;
      }

      // ── Find candidates across all pools ──
      const candidates = await findShiftCandidates(connection, shiftPools);

      if (candidates.length === 0) {
        process.stdout.write(".");
        await sleep(intervalMs);
        continue;
      }

      console.log(`\n🎯 ${candidates.length} positions need shifting across ${new Set(candidates.map(c => c.pool.toBase58())).size} pool(s)`);

      // ── Group by pool for efficient batching ──
      const byPool = new Map<string, ShiftCandidate[]>();
      for (const c of candidates) {
        const key = c.pool.toBase58();
        if (!byPool.has(key)) byPool.set(key, []);
        byPool.get(key)!.push(c);
      }

      for (const [poolStr, poolCandidates] of byPool) {
        const poolInfo = shiftPools.find(p => p.address.toBase58() === poolStr)!;
        const mintYStr = poolInfo.tokenMintY.toBase58();

        // Ensure cranker has ATA for this pool's token Y
        if (!crankerATAs.has(mintYStr)) {
          const ata = await ensureCrankerATA(connection, keypair, poolInfo.tokenMintY);
          crankerATAs.set(mintYStr, ata);
        }
        const crankerTokenY = crankerATAs.get(mintYStr)!;

        // Batch: ~80K CU per crank, fit ~15 per tx
        const MAX_PER_TX = 12;
        for (let i = 0; i < poolCandidates.length; i += MAX_PER_TX) {
          const batch = poolCandidates.slice(i, i + MAX_PER_TX);

          if (dryRun) {
            for (const c of batch) {
              console.log(`   [DRY] Pool ${poolStr.slice(0, 8)}... position ${c.address.toBase58().slice(0, 8)}... drift=${c.drift} clamp=${c.clampedDrift}`);
            }
            continue;
          }

          try {
            const tx = new Transaction();
            tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 80_000 * batch.length }));
            tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1000 }));

            let ixCount = 0;
            for (const candidate of batch) {
              const ix = buildCrankShiftIx(poolInfo, candidate, keypair.publicKey, crankerTokenY);
              if (!ix) continue;
              tx.add(ix);
              ixCount++;
            }

            if (ixCount === 0) continue;

            if (useJito) {
              tx.add(SystemProgram.transfer({
                fromPubkey: keypair.publicKey,
                toPubkey: JITO_TIP_ACCOUNT,
                lamports: JITO_TIP_LAMPORTS,
              }));
            }

            const { blockhash } = await connection.getLatestBlockhash();
            tx.recentBlockhash = blockhash;
            tx.feePayer = keypair.publicKey;
            tx.sign(keypair);

            if (useJito) {
              const b64 = tx.serialize().toString("base64");
              const resp = await fetch(`${JITO_BLOCK_ENGINE}/api/v1/bundles`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  jsonrpc: "2.0", id: 1,
                  method: "sendBundle",
                  params: [[b64]],
                }),
              });
              const result = await resp.json();
              if (result.error) {
                console.error(`   ❌ Jito error: ${JSON.stringify(result.error)}`);
              } else {
                totalBundles++;
                totalCranks += ixCount;
                console.log(`   ✅ Bundle: ${result.result} (${ixCount} cranks in pool ${poolStr.slice(0, 8)}... | total: ${totalCranks})`);
              }
            } else {
              const sig = await connection.sendRawTransaction(tx.serialize(), {
                skipPreflight: false,
                maxRetries: 3,
              });
              totalBundles++;
              totalCranks += ixCount;
              console.log(`   ✅ TX: ${sig} (${ixCount} cranks in pool ${poolStr.slice(0, 8)}... | total: ${totalCranks})`);
            }
          } catch (err: any) {
            console.error(`   ❌ TX error (pool ${poolStr.slice(0, 8)}...): ${err.message}`);
          }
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
