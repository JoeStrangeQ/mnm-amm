import { Connection, PublicKey, ComputeBudgetProgram } from '@solana/web3.js';
import * as anchor from '@coral-xyz/anchor';
import fs from 'fs';
import path from 'path';

const RPC = 'https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea';
const POOL = new PublicKey('6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk');
const BIN_ARRAY = new PublicKey('91Fh6m3QBucGRRtbVw7JymKP2YDAXUQctqMLUtxU3Rd');
const POSITION = new PublicKey('EsXQSFdLyN65NQ31qKQ3mNcwdhosLFKQHuhrSguKvm72');
const VAULT_X = new PublicKey('Cxnyp5p3ch2YPyyMkZ3ih9W62yyoExAvWVWzFZULMz6B');
const VAULT_Y = new PublicKey('7w6HexLD2sdhYAvyVNTFVQqr5dC8Yo9g2hvH5dkADR3e');

async function main() {
  const conn = new Connection(RPC, 'confirmed');
  const kp = anchor.web3.Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(
      path.resolve(process.env.HOME!, '.config/solana/mnm-mainnet/deploy-authority.json'), 'utf-8'
    )))
  );

  const idl = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../target/idl/mnm_amm.json'), 'utf-8'));
  const provider = new anchor.AnchorProvider(conn, new anchor.Wallet(kp), { commitment: 'confirmed' });
  const program = new anchor.Program(idl, provider);

  // Show current state
  const vxBal = await conn.getTokenAccountBalance(VAULT_X);
  const vyBal = await conn.getTokenAccountBalance(VAULT_Y);
  console.log('Vault: ' + vxBal.value.uiAmountString + ' SOL, ' + vyBal.value.uiAmountString + ' USDC');

  console.log('\nReconciling bins + position to match vault balances...');
  try {
    const tx = await (program.methods as any).reconcileBins()
      .accounts({
        pool: POOL,
        binArray: BIN_ARRAY,
        position: POSITION,
        tokenVaultX: VAULT_X,
        tokenVaultY: VAULT_Y,
        authority: kp.publicKey,
      })
      .preInstructions([
        ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }),
      ])
      .rpc();
    console.log('SUCCESS:', tx);
  } catch (err: any) {
    console.error('FAILED:', err.message);
    if (err.logs) console.error(err.logs.join('\n'));
  }
}
main().catch(console.error);
