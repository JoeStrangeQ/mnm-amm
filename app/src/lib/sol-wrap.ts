/**
 * WSOL wrap/unwrap helpers for native SOL transactions.
 *
 * When a pool uses native SOL (So111...2), the user needs a Wrapped SOL
 * token account. These helpers create the wrap/unwrap instructions to
 * prepend/append to the main transaction.
 */

import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  NATIVE_MINT,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
  createSyncNativeInstruction,
  createCloseAccountInstruction,
} from '@solana/spl-token';

/**
 * Build instructions to wrap SOL into WSOL for a transaction.
 *
 * Returns [preInstructions, postInstructions]:
 * - pre: create ATA (idempotent) + transfer SOL + syncNative
 * - post: closeAccount to unwrap leftover WSOL back to SOL
 */
export function buildWrapSolInstructions(
  owner: PublicKey,
  lamports: bigint | number,
): { pre: TransactionInstruction[]; post: TransactionInstruction[] } {
  const ata = getAssociatedTokenAddressSync(NATIVE_MINT, owner);
  const amount = typeof lamports === 'bigint' ? lamports : BigInt(lamports);

  const pre: TransactionInstruction[] = [
    // Create WSOL ATA if it doesn't exist
    createAssociatedTokenAccountIdempotentInstruction(owner, ata, owner, NATIVE_MINT),
    // Transfer SOL into the WSOL ATA
    SystemProgram.transfer({
      fromPubkey: owner,
      toPubkey: ata,
      lamports: amount,
    }),
    // Sync the token account balance
    createSyncNativeInstruction(ata),
  ];

  const post: TransactionInstruction[] = [
    // Close WSOL ATA after the swap to recover SOL
    createCloseAccountInstruction(ata, owner, owner),
  ];

  return { pre, post };
}

/**
 * Build instructions to unwrap WSOL back to native SOL (for output side).
 * Only the close instruction is needed — the swap deposits WSOL, then we close.
 */
export function buildUnwrapSolInstructions(
  owner: PublicKey,
): TransactionInstruction[] {
  const ata = getAssociatedTokenAddressSync(NATIVE_MINT, owner);
  return [
    createCloseAccountInstruction(ata, owner, owner),
  ];
}
