import { Connection, PublicKey, Keypair } from "@solana/web3.js";
import { AnchorProvider, Program, Wallet, BN } from "@coral-xyz/anchor";
import * as fs from "fs";

const IDL = JSON.parse(fs.readFileSync("target/idl/mnm_amm.json", "utf-8"));
const RPC = "https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea";
const POOL = new PublicKey("6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk");

async function main() {
  const maxShift = parseInt(process.argv[2] || "10");
  const crankReward = parseInt(process.argv[3] || "0");
  const raw = JSON.parse(fs.readFileSync(`${process.env.HOME}/.config/solana/mnm-mainnet/deploy-authority.json`, "utf-8"));
  const keypair = Keypair.fromSecretKey(Uint8Array.from(raw));
  const conn = new Connection(RPC, "confirmed");
  const wallet = new Wallet(keypair);
  const provider = new AnchorProvider(conn, wallet, { commitment: "confirmed" });
  const program = new Program(IDL, provider);

  console.log(`Setting max_shift_bins=${maxShift}, crank_reward_y=${crankReward} on pool ${POOL.toBase58()}`);

  const sig = await program.methods
    .configureShift(maxShift, new BN(crankReward))
    .accounts({
      pool: POOL,
      authority: keypair.publicKey,
    })
    .rpc();

  console.log(`✅ TX: ${sig}`);
}

main().catch(console.error);
