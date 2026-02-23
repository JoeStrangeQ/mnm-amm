#!/usr/bin/env npx ts-node
/**
 * Migrate all BinArray accounts from v1 (64-byte bins) to v2 (80-byte bins with total_shares).
 */

import { PublicKey, SystemProgram, ComputeBudgetProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { Program, AnchorProvider, Wallet } from "@coral-xyz/anchor";
import { getBinArrayAddress } from "../../sdk/src/pda";
import {
  parseArgs, createProvider, loadKeypair, PROGRAM_ID,
  info, success, fail,
} from "./common";

const IDL = require("../../target/idl/mnm_amm.json");

const POOLS = [
  { name: "SOL/USDC (25bps)", address: "6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk" },
  { name: "SOL/USDC (50bps)", address: "J7bVBsCeBJmF4p7BQBqMNr6jU5RVNXPTdRyNtnD7h3Br" },
  { name: "PUMP/USDC", address: "EdiJFxT28xQNckBbGot1apaYJmsskvPQQHVv3T4aQTjs" },
];

const POOL_BIN_ARRAY_INDICES: Record<string, number[]> = {
  "6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk": [-16, 0],
  "J7bVBsCeBJmF4p7BQBqMNr6jU5RVNXPTdRyNtnD7h3Br": [0, 13, 14],
  "EdiJFxT28xQNckBbGot1apaYJmsskvPQQHVv3T4aQTjs": [-83, -82, -72, 0],
};

async function main() {
  const args = parseArgs();
  const keypair = loadKeypair(args.walletPath);
  const provider = createProvider(args.rpcUrl, keypair);
  // Override IDL address with mainnet program ID
  const idlWithCorrectAddress = { ...IDL, address: PROGRAM_ID.toBase58() };
  const program = new Program(idlWithCorrectAddress, provider);
  const conn = provider.connection;

  console.log("🔄 MnM BinArray Migration v1→v2\n");
  console.log(`   Authority: ${keypair.publicKey.toBase58()}\n`);

  for (const pool of POOLS) {
    const poolPk = new PublicKey(pool.address);
    const indices = POOL_BIN_ARRAY_INDICES[pool.address] || [];

    console.log(`━━━ ${pool.name} (${pool.address.slice(0, 8)}...) ━━━`);

    for (const arrayIndex of indices) {
      const [binArrayAddr] = getBinArrayAddress(poolPk, arrayIndex, PROGRAM_ID);
      
      const acctInfo = await conn.getAccountInfo(binArrayAddr);
      if (!acctInfo) {
        info(`  BinArray[${arrayIndex}] not found, skipping`);
        continue;
      }

      info(`  BinArray[${arrayIndex}] size=${acctInfo.data.length} addr=${binArrayAddr.toBase58()}`);

      if (acctInfo.data.length >= 5232) {
        info(`  Already migrated, skipping`);
        continue;
      }

      try {
        const ix = await program.methods
          .migrateBinArray()
          .accounts({
            pool: poolPk,
            binArray: binArrayAddr,
            authority: keypair.publicKey,
            systemProgram: SystemProgram.programId,
          })
          .instruction();

        const tx = new Transaction().add(
          ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }),
          ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }),
          ix
        );

        const sig = await sendAndConfirmTransaction(conn, tx, [keypair], {
          commitment: "confirmed",
        });
        success(`  Migrated! sig: ${sig}`);
      } catch (err: any) {
        fail(`  Migration failed: ${err.message || err}`);
      }
    }
    console.log();
  }

  // Verify
  console.log("━━━ Verification ━━━");
  for (const pool of POOLS) {
    const poolPk = new PublicKey(pool.address);
    const indices = POOL_BIN_ARRAY_INDICES[pool.address] || [];
    for (const arrayIndex of indices) {
      const [binArrayAddr] = getBinArrayAddress(poolPk, arrayIndex, PROGRAM_ID);
      const acctInfo = await conn.getAccountInfo(binArrayAddr);
      if (acctInfo) {
        const status = acctInfo.data.length >= 5232 ? "✅" : "❌";
        console.log(`  ${status} ${pool.name} BinArray[${arrayIndex}]: ${acctInfo.data.length} bytes`);
      }
    }
  }
}

main().catch(err => fail("Unexpected error", err));
