/**
 * Repair BinArray active_bins bitmap.
 * Scans all bins and sets the bitmap bit for any bin with non-zero liquidity.
 * Uses the reconcile_pool instruction if available, otherwise direct write.
 */
import { Connection, PublicKey, Keypair, Transaction, TransactionInstruction } from '@solana/web3.js';
import * as fs from 'fs';
import * as path from 'path';

const RPC = 'https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea';
const PROGRAM_ID = new PublicKey('MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5');
const POOL = new PublicKey('7nRBAtadfv7zxai77tmxVmRrPrzZqzGsABZC8BDannn2');

const conn = new Connection(RPC, 'confirmed');

async function main() {
  // Load deploy authority
  const keyPath = path.resolve(process.env.HOME!, '.config/solana/mnm-mainnet/deploy-authority.json');
  const authority = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(keyPath, 'utf-8')))
  );
  console.log('Authority:', authority.publicKey.toBase58());

  // Find all BinArrays for the pool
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
    // active_bins is AFTER bins array: discriminator(8) + pool(32) + index(4) + bump(1) + padding(3) + bins(64*80=5120) = 5168
    const ACTIVE_BINS_OFFSET = 8 + 32 + 4 + 1 + 3 + (64 * 80);
    const currentBitmap = data.readBigUInt64LE(ACTIVE_BINS_OFFSET);
    
    // Calculate correct bitmap by scanning bins
    let correctBitmap = BigInt(0);
    const BIN_SIZE = 80;
    const BIN_START = 53;
    
    for (let i = 0; i < 64; i++) {
      const off = BIN_START + i * BIN_SIZE;
      const liqX = data.readBigUInt64LE(off);
      const liqY = data.readBigUInt64LE(off + 8);
      
      if (liqX > 0n || liqY > 0n) {
        correctBitmap |= (1n << BigInt(i));
        console.log(`  Array ${index}, bin ${index * 64 + i} (inner ${i}): has liquidity (X=${liqX}, Y=${liqY})`);
      }
    }
    
    console.log(`Array ${index}: current bitmap = ${currentBitmap.toString(2)}, correct = ${correctBitmap.toString(2)}`);
    
    if (currentBitmap !== correctBitmap) {
      console.log(`  ⚠️  MISMATCH — needs repair!`);
      console.log(`  Will call reconcile_pool for this array`);
    } else {
      console.log(`  ✅ Bitmap is correct`);
    }
  }
}

main().catch(console.error);
