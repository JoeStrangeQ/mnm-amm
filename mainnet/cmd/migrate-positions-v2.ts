import { Connection, PublicKey, Transaction, ComputeBudgetProgram, Keypair, SystemProgram } from "@solana/web3.js";
import * as fs from "fs";

const RPC = "https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea";
const PROGRAM_ID = new PublicKey("MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5");
const POOL = new PublicKey("6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk");
const WALLET_PATH = `${process.env.HOME}/.config/solana/mnm-mainnet/deploy-authority.json`;
const OWNER = new PublicKey("2CCtia1gzakSqQjF1APUbVPh4L3CW7XKCGjyVjgiNuzw");
const D = 8;

const positions = [
  "HJiSuc75x4jHMh6AjP7dMEXWeofMvjbAe9kbEr3ZQhjx",
  "4fTapWaEvqDHTcFHa8G1AgUeBdQfMVsHVaRuMyUpgPgV",
];

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const raw = JSON.parse(fs.readFileSync(WALLET_PATH, "utf-8"));
  const keypair = Keypair.fromSecretKey(Uint8Array.from(raw));
  
  // NOTE: migrate_position_v2 requires the OWNER to sign (for realloc payer)
  // Deploy authority != position owner. We need Joe's wallet to sign.
  // Let's check if deploy authority is the owner...
  console.log("Deploy authority:", keypair.publicKey.toBase58());
  console.log("Position owner:", OWNER.toBase58());
  console.log("Same?", keypair.publicKey.equals(OWNER));

  for (const posStr of positions) {
    const posKey = new PublicKey(posStr);
    const acct = await conn.getAccountInfo(posKey);
    if (!acct) { console.log(`Position ${posStr} not found`); continue; }
    
    console.log(`\nPosition: ${posStr}`);
    console.log(`  Size: ${acct.data.length} bytes`);
    
    const lowerBinId = acct.data.readInt32LE(D + 64);
    const poolKey = new PublicKey(acct.data.subarray(D + 32, D + 64));
    console.log(`  Pool: ${poolKey.toBase58()}`);
    console.log(`  Lower bin: ${lowerBinId}`);
    
    // Check if already v2
    if (acct.data.length >= 3824) {
      console.log("  Already v2, skipping");
      continue;
    }
    
    // Compute bin array index
    const binArrayIndex = Math.floor(lowerBinId / 64);
    console.log(`  Bin array index: ${binArrayIndex}`);
    
    const buf = Buffer.alloc(4);
    buf.writeInt32LE(binArrayIndex);
    const [binArray] = PublicKey.findProgramAddressSync(
      [Buffer.from("bin_array"), poolKey.toBuffer(), buf],
      PROGRAM_ID
    );
    console.log(`  Bin array: ${binArray.toBase58()}`);
  }
}

main().catch(console.error);
