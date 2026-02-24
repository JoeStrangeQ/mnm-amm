import { Connection, PublicKey, Keypair, Transaction, TransactionInstruction } from '@solana/web3.js';
import * as fs from 'fs';
import * as path from 'path';
import { AnchorProvider, Program, Wallet, BN } from '@coral-xyz/anchor';
import IDL from '../../target/idl/mnm_amm.json';

const RPC = 'https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea';
const PROGRAM_ID = new PublicKey('MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5');
const POOL = new PublicKey('7nRBAtadfv7zxai77tmxVmRrPrzZqzGsABZC8BDannn2');

async function main() {
  const keyPath = path.resolve(process.env.HOME!, '.config/solana/mnm-mainnet/deploy-authority.json');
  const authority = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(keyPath, 'utf-8')))
  );
  
  const conn = new Connection(RPC, 'confirmed');
  const wallet = new Wallet(authority);
  const provider = new AnchorProvider(conn, wallet, { commitment: 'confirmed' });
  const program = new Program(IDL as any, provider);

  // Find BinArrays for the pool
  const accounts = await conn.getProgramAccounts(PROGRAM_ID, {
    filters: [
      { dataSize: 5232 },
      { memcmp: { offset: 8, bytes: POOL.toBase58() } }
    ]
  });

  console.log(`Found ${accounts.length} BinArrays`);

  for (const acc of accounts) {
    const data = acc.account.data;
    const index = data.readInt32LE(40);
    const currentBitmap = data.readBigUInt64LE(45);
    
    // Check if needs repair
    let hasBins = false;
    const BIN_SIZE = 80;
    const BIN_START = 53;
    for (let i = 0; i < 64; i++) {
      const off = BIN_START + i * BIN_SIZE;
      const liqX = data.readBigUInt64LE(off);
      const liqY = data.readBigUInt64LE(off + 8);
      if (liqX > 0n || liqY > 0n) hasBins = true;
    }
    
    if (!hasBins && currentBitmap === 0n) {
      console.log(`Array ${index}: no liquidity, skipping`);
      continue;
    }

    console.log(`Reconciling array ${index} (address: ${acc.pubkey.toBase58()})...`);
    
    try {
      const tx = await (program.methods as any)
        .reconcilePool()
        .accounts({
          pool: POOL,
          binArray: acc.pubkey,
          authority: authority.publicKey,
        })
        .rpc();
      
      console.log(`  ✅ Done: ${tx}`);
    } catch (e: any) {
      console.error(`  ❌ Failed:`, e.message || e);
    }
  }

  // Verify
  console.log('\nVerifying...');
  const after = await conn.getProgramAccounts(PROGRAM_ID, {
    filters: [
      { dataSize: 5232 },
      { memcmp: { offset: 8, bytes: POOL.toBase58() } }
    ]
  });
  for (const acc of after) {
    const data = acc.account.data;
    const index = data.readInt32LE(40);
    const bitmap = data.readBigUInt64LE(45);
    console.log(`Array ${index}: bitmap = ${bitmap.toString(2)}`);
  }
}

main().catch(console.error);
