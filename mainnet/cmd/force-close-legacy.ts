import { Connection, PublicKey, ComputeBudgetProgram } from '@solana/web3.js';
import * as anchor from '@coral-xyz/anchor';
import fs from 'fs';
import path from 'path';

const RPC = 'https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea';
const PROGRAM_ID = new PublicKey('MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5');
const POOL = new PublicKey('6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk');
const LEGACY_POSITION = new PublicKey('BGMKDpEVwajqMqrnrrkSQ3TxJBHu14iATPB3t73xh3NN');
const BIN_ARRAY = new PublicKey('91Fh6m3QBucGRRtbVw7JymKP2YDAXUQctqMLUtxU3Rd');

async function main() {
  const conn = new Connection(RPC, 'confirmed');
  
  const authorityPath = path.resolve(process.env.HOME!, '.config/solana/mnm-mainnet/deploy-authority.json');
  const authorityKeypair = anchor.web3.Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(authorityPath, 'utf-8')))
  );
  console.log('Authority:', authorityKeypair.publicKey.toBase58());

  const idlPath = path.resolve(__dirname, '../../target/idl/mnm_amm.json');
  const idl = JSON.parse(fs.readFileSync(idlPath, 'utf-8'));
  
  const provider = new anchor.AnchorProvider(conn, new anchor.Wallet(authorityKeypair), { commitment: 'confirmed' });
  const program = new anchor.Program(idl, provider);

  // Verify position exists
  const posAcct = await conn.getAccountInfo(LEGACY_POSITION);
  if (!posAcct) { console.log('Position already closed!'); return; }
  console.log('Legacy position size:', posAcct.data.length, '(expected 2664)');

  console.log('\nExecuting force_close_legacy (bin cleanup + account close, no token transfer)...');
  
  try {
    const tx = await (program.methods as any).forceCloseLegacy()
      .accounts({
        pool: POOL,
        legacyPosition: LEGACY_POSITION,
        binArray: BIN_ARRAY,
        authority: authorityKeypair.publicKey,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .preInstructions([
        ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }),
      ])
      .rpc();
    
    console.log('SUCCESS:', tx);
  } catch (err: any) {
    console.error('FAILED:', err.message);
    if (err.logs) console.error('Logs:', err.logs.join('\n'));
  }
}

main().catch(console.error);
