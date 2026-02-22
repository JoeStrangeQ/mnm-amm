import { BN } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { parseArgs, loadKeypair, createProvider, DEFAULT_RPC_URL, DEFAULT_WALLET_PATH, PROGRAM_ID } from "./common";
import { MnmClient } from "../../sdk/src/client";

async function main() {
  const poolAddress = process.argv[2];
  if (!poolAddress) {
    console.error("Usage: npx tsx configure-shift.ts <pool-address>");
    process.exit(1);
  }

  const keypair = loadKeypair(DEFAULT_WALLET_PATH!);
  const provider = createProvider(DEFAULT_RPC_URL!, keypair);
  const client = new MnmClient(provider, PROGRAM_ID);

  const pool = new PublicKey(poolAddress);
  
  console.log(`Configuring shift for pool: ${pool.toBase58()}`);
  console.log(`  shiftEnabled: 1 (ON)`);
  console.log(`  shiftDefaultMode: 3 (Both directions)`);
  console.log(`  maxShiftBins: 1`);
  console.log(`  shiftCooldownSlots: 0`);

  try {
    const sig = await client.configureShift(
      pool,
      1,    // shiftEnabled = ON
      3,    // shiftDefaultMode = Both directions
      1,    // maxShiftBins
      new BN(0), // no cooldown
    );
    console.log(`✅ Shift configured! TX: ${sig}`);
  } catch (err: any) {
    console.error(`❌ Failed: ${err.message}`);
    process.exit(1);
  }
}

main();
