import { ProgramTestContext } from "solana-bankrun";
import {
  PublicKey,
  Keypair,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  SYSVAR_RENT_PUBKEY,
} from "@solana/web3.js";
import * as crypto from "crypto";
import BN from "bn.js";

// ============================================================================
// Constants
// ============================================================================

export const PROGRAM_ID = new PublicKey(
  "AZT6LbAaaGMZsr7WXVGey5NuNskZzqjuzp66S5fFfdMo"
);

export const TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
);

// SPL Token account sizes
const MINT_SIZE = 82;
const ACCOUNT_SIZE = 165;

// Anchor account sizes (with 8-byte discriminator)
export const POOL_SIZE = 8 + 376; // 384
export const TICK_MAP_SIZE = 8 + 216; // 224
export const BIN_ARRAY_SIZE = 8 + 5224; // 5232 (bins: 64 * 80 = 5120, + header/trailing)
export const POSITION_SIZE = 8 + 2656; // 2664

export const BINS_PER_ARRAY = 64;

// ============================================================================
// Discriminator helpers
// ============================================================================

export function getInstructionDiscriminator(name: string): Buffer {
  return Buffer.from(
    crypto
      .createHash("sha256")
      .update(`global:${name}`)
      .digest()
      .subarray(0, 8)
  );
}

export function getAccountDiscriminator(name: string): Buffer {
  return Buffer.from(
    crypto
      .createHash("sha256")
      .update(`account:${name}`)
      .digest()
      .subarray(0, 8)
  );
}

// ============================================================================
// PDA derivation
// ============================================================================

export function getPoolAddress(
  mintX: PublicKey,
  mintY: PublicKey,
  binStep: number
): [PublicKey, number] {
  const binStepBuf = Buffer.alloc(2);
  binStepBuf.writeUInt16LE(binStep);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("pool"), mintX.toBuffer(), mintY.toBuffer(), binStepBuf],
    PROGRAM_ID
  );
}

export function getTickMapAddress(pool: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("tick_map"), pool.toBuffer()],
    PROGRAM_ID
  );
}

export function getVaultXAddress(pool: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vault_x"), pool.toBuffer()],
    PROGRAM_ID
  );
}

export function getVaultYAddress(pool: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vault_y"), pool.toBuffer()],
    PROGRAM_ID
  );
}

export function getBinArrayAddress(
  pool: PublicKey,
  index: number
): [PublicKey, number] {
  const indexBuf = Buffer.alloc(4);
  indexBuf.writeInt32LE(index);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("bin_array"), pool.toBuffer(), indexBuf],
    PROGRAM_ID
  );
}

export function getPositionAddress(
  pool: PublicKey,
  owner: PublicKey,
  lowerBinId: number
): [PublicKey, number] {
  const binIdBuf = Buffer.alloc(4);
  binIdBuf.writeInt32LE(lowerBinId);
  return PublicKey.findProgramAddressSync(
    [
      Buffer.from("position"),
      pool.toBuffer(),
      owner.toBuffer(),
      binIdBuf,
    ],
    PROGRAM_ID
  );
}

// ============================================================================
// SPL Token raw instruction builders
// ============================================================================

function createInitializeMintIx(
  mint: PublicKey,
  decimals: number,
  mintAuthority: PublicKey,
  freezeAuthority: PublicKey | null
): TransactionInstruction {
  // InitializeMint instruction index = 0
  const data = Buffer.alloc(67);
  data.writeUInt8(0, 0); // instruction index
  data.writeUInt8(decimals, 1);
  mintAuthority.toBuffer().copy(data, 2);
  if (freezeAuthority) {
    data.writeUInt8(1, 34); // COption::Some
    freezeAuthority.toBuffer().copy(data, 35);
  } else {
    data.writeUInt8(0, 34); // COption::None
    // remaining 32 bytes are zeros
  }

  return new TransactionInstruction({
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
    ],
    programId: TOKEN_PROGRAM_ID,
    data,
  });
}

function createInitializeAccountIx(
  account: PublicKey,
  mint: PublicKey,
  owner: PublicKey
): TransactionInstruction {
  // InitializeAccount instruction index = 1
  const data = Buffer.alloc(1);
  data.writeUInt8(1, 0);

  return new TransactionInstruction({
    keys: [
      { pubkey: account, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
    ],
    programId: TOKEN_PROGRAM_ID,
    data,
  });
}

function createMintToIx(
  mint: PublicKey,
  dest: PublicKey,
  authority: PublicKey,
  amount: number | bigint
): TransactionInstruction {
  // MintTo instruction index = 7
  const data = Buffer.alloc(9);
  data.writeUInt8(7, 0);
  data.writeBigUInt64LE(BigInt(amount), 1);

  return new TransactionInstruction({
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: dest, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    programId: TOKEN_PROGRAM_ID,
    data,
  });
}

// ============================================================================
// Token helpers using raw instructions
// ============================================================================

export async function createMint(
  context: ProgramTestContext,
  payer: Keypair,
  mintAuthority: PublicKey,
  decimals: number = 6
): Promise<Keypair> {
  const mint = Keypair.generate();
  const rent = await context.banksClient.getRent();
  const lamports = await rent.minimumBalance(BigInt(MINT_SIZE));

  const tx = new Transaction();
  tx.add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mint.publicKey,
      space: MINT_SIZE,
      lamports: Number(lamports),
      programId: TOKEN_PROGRAM_ID,
    })
  );
  tx.add(createInitializeMintIx(mint.publicKey, decimals, mintAuthority, null));

  tx.recentBlockhash = context.lastBlockhash;
  tx.feePayer = payer.publicKey;
  tx.sign(payer, mint);

  await context.banksClient.processTransaction(tx);
  return mint;
}

export async function createTokenAccount(
  context: ProgramTestContext,
  payer: Keypair,
  mint: PublicKey,
  owner: PublicKey
): Promise<Keypair> {
  const account = Keypair.generate();
  const rent = await context.banksClient.getRent();
  const lamports = await rent.minimumBalance(BigInt(ACCOUNT_SIZE));

  const tx = new Transaction();
  tx.add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: account.publicKey,
      space: ACCOUNT_SIZE,
      lamports: Number(lamports),
      programId: TOKEN_PROGRAM_ID,
    })
  );
  tx.add(
    createInitializeAccountIx(account.publicKey, mint, owner)
  );

  tx.recentBlockhash = context.lastBlockhash;
  tx.feePayer = payer.publicKey;
  tx.sign(payer, account);

  await context.banksClient.processTransaction(tx);
  return account;
}

export async function mintTo(
  context: ProgramTestContext,
  payer: Keypair,
  mint: PublicKey,
  dest: PublicKey,
  authority: Keypair,
  amount: number | bigint
): Promise<void> {
  const tx = new Transaction();
  tx.add(createMintToIx(mint, dest, authority.publicKey, amount));

  tx.recentBlockhash = context.lastBlockhash;
  tx.feePayer = payer.publicKey;

  // Deduplicate signers by pubkey
  const signers = [payer];
  if (!authority.publicKey.equals(payer.publicKey)) {
    signers.push(authority);
  }
  tx.sign(...signers);

  await context.banksClient.processTransaction(tx);
}

// ============================================================================
// Transaction sending
// ============================================================================

export async function sendTx(
  context: ProgramTestContext,
  instructions: TransactionInstruction[],
  signers: Keypair[]
): Promise<void> {
  const tx = new Transaction();
  for (const ix of instructions) {
    tx.add(ix);
  }
  tx.recentBlockhash = context.lastBlockhash;
  tx.feePayer = signers[0].publicKey;
  tx.sign(...signers);

  await context.banksClient.processTransaction(tx);
}

export async function sendTxWithMeta(
  context: ProgramTestContext,
  instructions: TransactionInstruction[],
  signers: Keypair[]
) {
  const tx = new Transaction();
  for (const ix of instructions) {
    tx.add(ix);
  }
  tx.recentBlockhash = context.lastBlockhash;
  tx.feePayer = signers[0].publicKey;
  tx.sign(...signers);

  return await context.banksClient.processTransaction(tx);
}

export async function sendTxExpectFail(
  context: ProgramTestContext,
  instructions: TransactionInstruction[],
  signers: Keypair[]
): Promise<string | null> {
  const tx = new Transaction();
  for (const ix of instructions) {
    tx.add(ix);
  }
  tx.recentBlockhash = context.lastBlockhash;
  tx.feePayer = signers[0].publicKey;
  tx.sign(...signers);

  const result = await context.banksClient.tryProcessTransaction(tx);
  return result.result; // null if success, error string if failure
}

// ============================================================================
// Instruction builders
// ============================================================================

export function buildInitializePoolIx(
  pool: PublicKey,
  tokenMintX: PublicKey,
  tokenMintY: PublicKey,
  authority: PublicKey,
  binStep: number,
  activeBinId: number,
  protocolFeeBps: number,
  lpFeeBps: number,
  tokenProgramX: PublicKey = TOKEN_PROGRAM_ID,
  tokenProgramY: PublicKey = TOKEN_PROGRAM_ID
): TransactionInstruction {
  const disc = getInstructionDiscriminator("initialize_pool");
  const data = Buffer.alloc(8 + 2 + 4 + 2 + 2); // disc + bin_step + active_bin_id + protocol_fee_bps + lp_fee_bps
  disc.copy(data, 0);
  data.writeUInt16LE(binStep, 8);
  data.writeInt32LE(activeBinId, 10);
  data.writeUInt16LE(protocolFeeBps, 14);
  data.writeUInt16LE(lpFeeBps, 16);

  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: true },
      { pubkey: tokenMintX, isSigner: false, isWritable: false },
      { pubkey: tokenMintY, isSigner: false, isWritable: false },
      { pubkey: tokenProgramX, isSigner: false, isWritable: false },
      { pubkey: tokenProgramY, isSigner: false, isWritable: false },
      { pubkey: authority, isSigner: true, isWritable: true },
      {
        pubkey: SystemProgram.programId,
        isSigner: false,
        isWritable: false,
      },
    ],
    programId: PROGRAM_ID,
    data,
  });
}

export function buildInitializeTickMapIx(
  pool: PublicKey,
  tickMap: PublicKey,
  authority: PublicKey
): TransactionInstruction {
  const disc = getInstructionDiscriminator("initialize_tick_map");

  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: true },
      { pubkey: tickMap, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: true },
      {
        pubkey: SystemProgram.programId,
        isSigner: false,
        isWritable: false,
      },
    ],
    programId: PROGRAM_ID,
    data: disc,
  });
}

export function buildInitializeVaultsIx(
  pool: PublicKey,
  tokenMintX: PublicKey,
  tokenMintY: PublicKey,
  tokenVaultX: PublicKey,
  tokenVaultY: PublicKey,
  authority: PublicKey,
  tokenProgramX: PublicKey = TOKEN_PROGRAM_ID,
  tokenProgramY: PublicKey = TOKEN_PROGRAM_ID
): TransactionInstruction {
  const disc = getInstructionDiscriminator("initialize_vaults");

  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: true },
      { pubkey: tokenMintX, isSigner: false, isWritable: false },
      { pubkey: tokenMintY, isSigner: false, isWritable: false },
      { pubkey: tokenVaultX, isSigner: false, isWritable: true },
      { pubkey: tokenVaultY, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: true },
      { pubkey: tokenProgramX, isSigner: false, isWritable: false },
      { pubkey: tokenProgramY, isSigner: false, isWritable: false },
      {
        pubkey: SystemProgram.programId,
        isSigner: false,
        isWritable: false,
      },
    ],
    programId: PROGRAM_ID,
    data: disc,
  });
}

export function buildInitializeBinArrayIx(
  pool: PublicKey,
  binArray: PublicKey,
  authority: PublicKey,
  index: number
): TransactionInstruction {
  const disc = getInstructionDiscriminator("initialize_bin_array");
  const data = Buffer.alloc(8 + 4);
  disc.copy(data, 0);
  data.writeInt32LE(index, 8);

  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: true },
      { pubkey: binArray, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: true },
      {
        pubkey: SystemProgram.programId,
        isSigner: false,
        isWritable: false,
      },
    ],
    programId: PROGRAM_ID,
    data,
  });
}

export function buildInitializePositionIx(
  pool: PublicKey,
  position: PublicKey,
  owner: PublicKey,
  lowerBinId: number
): TransactionInstruction {
  const disc = getInstructionDiscriminator("initialize_position");
  const data = Buffer.alloc(8 + 4);
  disc.copy(data, 0);
  data.writeInt32LE(lowerBinId, 8);

  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: false },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
      {
        pubkey: SystemProgram.programId,
        isSigner: false,
        isWritable: false,
      },
    ],
    programId: PROGRAM_ID,
    data,
  });
}

export interface LiquidityParam {
  binId: number;
  amountX: bigint;
  amountY: bigint;
}

export function buildAddLiquidityIx(
  pool: PublicKey,
  tickMap: PublicKey,
  binArray: PublicKey,
  position: PublicKey,
  tokenMintX: PublicKey,
  tokenMintY: PublicKey,
  tokenVaultX: PublicKey,
  tokenVaultY: PublicKey,
  userTokenX: PublicKey,
  userTokenY: PublicKey,
  owner: PublicKey,
  params: LiquidityParam[],
  tokenProgramX: PublicKey = TOKEN_PROGRAM_ID,
  tokenProgramY: PublicKey = TOKEN_PROGRAM_ID
): TransactionInstruction {
  const disc = getInstructionDiscriminator("add_liquidity");

  // Borsh serialize Vec<LiquidityParam>
  // Vec = 4 bytes LE length + elements
  // Each element: bin_id (i32 = 4) + amount_x (u64 = 8) + amount_y (u64 = 8) = 20 bytes
  const dataLen = 8 + 4 + params.length * 20;
  const data = Buffer.alloc(dataLen);
  disc.copy(data, 0);
  data.writeUInt32LE(params.length, 8);

  let offset = 12;
  for (const p of params) {
    data.writeInt32LE(p.binId, offset);
    offset += 4;
    data.writeBigUInt64LE(p.amountX, offset);
    offset += 8;
    data.writeBigUInt64LE(p.amountY, offset);
    offset += 8;
  }

  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: true },
      { pubkey: tickMap, isSigner: false, isWritable: true },
      { pubkey: binArray, isSigner: false, isWritable: true },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: tokenMintX, isSigner: false, isWritable: false },
      { pubkey: tokenMintY, isSigner: false, isWritable: false },
      { pubkey: tokenVaultX, isSigner: false, isWritable: true },
      { pubkey: tokenVaultY, isSigner: false, isWritable: true },
      { pubkey: userTokenX, isSigner: false, isWritable: true },
      { pubkey: userTokenY, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: tokenProgramX, isSigner: false, isWritable: false },
      { pubkey: tokenProgramY, isSigner: false, isWritable: false },
    ],
    programId: PROGRAM_ID,
    data,
  });
}

export function buildSwapIx(
  pool: PublicKey,
  tickMap: PublicKey,
  binArray: PublicKey,
  tokenMintX: PublicKey,
  tokenMintY: PublicKey,
  tokenVaultX: PublicKey,
  tokenVaultY: PublicKey,
  userTokenIn: PublicKey,
  userTokenOut: PublicKey,
  user: PublicKey,
  amountIn: bigint,
  minAmountOut: bigint,
  swapXtoY: boolean,
  tokenProgramIn: PublicKey = TOKEN_PROGRAM_ID,
  tokenProgramOut: PublicKey = TOKEN_PROGRAM_ID
): TransactionInstruction {
  const disc = getInstructionDiscriminator("swap");

  // amount_in (u64=8) + min_amount_out (u64=8) + swap_x_to_y (bool=1) = 17
  const data = Buffer.alloc(8 + 8 + 8 + 1);
  disc.copy(data, 0);
  data.writeBigUInt64LE(amountIn, 8);
  data.writeBigUInt64LE(minAmountOut, 16);
  data.writeUInt8(swapXtoY ? 1 : 0, 24);

  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: true },
      { pubkey: tickMap, isSigner: false, isWritable: true },
      { pubkey: binArray, isSigner: false, isWritable: true },
      { pubkey: tokenMintX, isSigner: false, isWritable: false },
      { pubkey: tokenMintY, isSigner: false, isWritable: false },
      { pubkey: tokenVaultX, isSigner: false, isWritable: true },
      { pubkey: tokenVaultY, isSigner: false, isWritable: true },
      { pubkey: userTokenIn, isSigner: false, isWritable: true },
      { pubkey: userTokenOut, isSigner: false, isWritable: true },
      { pubkey: user, isSigner: true, isWritable: false },
      { pubkey: tokenProgramIn, isSigner: false, isWritable: false },
      { pubkey: tokenProgramOut, isSigner: false, isWritable: false },
    ],
    programId: PROGRAM_ID,
    data,
  });
}

export function buildRemoveLiquidityIx(
  pool: PublicKey,
  tickMap: PublicKey,
  binArray: PublicKey,
  position: PublicKey,
  tokenMintX: PublicKey,
  tokenMintY: PublicKey,
  tokenVaultX: PublicKey,
  tokenVaultY: PublicKey,
  userTokenX: PublicKey,
  userTokenY: PublicKey,
  owner: PublicKey,
  binIds: number[],
  amounts: bigint[],
  tokenProgramX: PublicKey = TOKEN_PROGRAM_ID,
  tokenProgramY: PublicKey = TOKEN_PROGRAM_ID
): TransactionInstruction {
  const disc = getInstructionDiscriminator("remove_liquidity");

  // Vec<i32> = 4 + len*4, Vec<u64> = 4 + len*8
  const dataLen = 8 + (4 + binIds.length * 4) + (4 + amounts.length * 8);
  const data = Buffer.alloc(dataLen);
  disc.copy(data, 0);

  let offset = 8;
  // bin_ids Vec<i32>
  data.writeUInt32LE(binIds.length, offset);
  offset += 4;
  for (const id of binIds) {
    data.writeInt32LE(id, offset);
    offset += 4;
  }
  // amounts Vec<u64>
  data.writeUInt32LE(amounts.length, offset);
  offset += 4;
  for (const amt of amounts) {
    data.writeBigUInt64LE(amt, offset);
    offset += 8;
  }

  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: true },
      { pubkey: tickMap, isSigner: false, isWritable: true },
      { pubkey: binArray, isSigner: false, isWritable: true },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: tokenMintX, isSigner: false, isWritable: false },
      { pubkey: tokenMintY, isSigner: false, isWritable: false },
      { pubkey: tokenVaultX, isSigner: false, isWritable: true },
      { pubkey: tokenVaultY, isSigner: false, isWritable: true },
      { pubkey: userTokenX, isSigner: false, isWritable: true },
      { pubkey: userTokenY, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
      { pubkey: tokenProgramX, isSigner: false, isWritable: false },
      { pubkey: tokenProgramY, isSigner: false, isWritable: false },
    ],
    programId: PROGRAM_ID,
    data,
  });
}

export function buildClaimFeesIx(
  pool: PublicKey,
  position: PublicKey,
  binArray: PublicKey,
  tokenMintX: PublicKey,
  tokenMintY: PublicKey,
  tokenVaultX: PublicKey,
  tokenVaultY: PublicKey,
  userTokenX: PublicKey,
  userTokenY: PublicKey,
  owner: PublicKey,
  tokenProgramX: PublicKey = TOKEN_PROGRAM_ID,
  tokenProgramY: PublicKey = TOKEN_PROGRAM_ID
): TransactionInstruction {
  const disc = getInstructionDiscriminator("claim_fees");

  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: false },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: binArray, isSigner: false, isWritable: false },
      { pubkey: tokenMintX, isSigner: false, isWritable: false },
      { pubkey: tokenMintY, isSigner: false, isWritable: false },
      { pubkey: tokenVaultX, isSigner: false, isWritable: true },
      { pubkey: tokenVaultY, isSigner: false, isWritable: true },
      { pubkey: userTokenX, isSigner: false, isWritable: true },
      { pubkey: userTokenY, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
      { pubkey: tokenProgramX, isSigner: false, isWritable: false },
      { pubkey: tokenProgramY, isSigner: false, isWritable: false },
    ],
    programId: PROGRAM_ID,
    data: disc,
  });
}

export function buildMoveLiquidityIx(
  pool: PublicKey,
  tickMap: PublicKey,
  binArray: PublicKey,
  position: PublicKey,
  owner: PublicKey,
  sourceBins: number[],
  destBins: number[],
  amounts: bigint[]
): TransactionInstruction {
  const disc = getInstructionDiscriminator("move_liquidity");

  // Vec<i32> + Vec<i32> + Vec<u64>
  const dataLen =
    8 +
    (4 + sourceBins.length * 4) +
    (4 + destBins.length * 4) +
    (4 + amounts.length * 8);
  const data = Buffer.alloc(dataLen);
  disc.copy(data, 0);

  let offset = 8;
  // source_bins
  data.writeUInt32LE(sourceBins.length, offset);
  offset += 4;
  for (const id of sourceBins) {
    data.writeInt32LE(id, offset);
    offset += 4;
  }
  // dest_bins
  data.writeUInt32LE(destBins.length, offset);
  offset += 4;
  for (const id of destBins) {
    data.writeInt32LE(id, offset);
    offset += 4;
  }
  // amounts
  data.writeUInt32LE(amounts.length, offset);
  offset += 4;
  for (const amt of amounts) {
    data.writeBigUInt64LE(amt, offset);
    offset += 8;
  }

  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: true },
      { pubkey: tickMap, isSigner: false, isWritable: true },
      { pubkey: binArray, isSigner: false, isWritable: true },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    programId: PROGRAM_ID,
    data,
  });
}

export function buildSetShiftModeIx(
  pool: PublicKey,
  position: PublicKey,
  binArray: PublicKey,
  owner: PublicKey,
  mode: number
): TransactionInstruction {
  const disc = getInstructionDiscriminator("set_shift_mode");
  const data = Buffer.alloc(8 + 1);
  disc.copy(data, 0);
  data.writeUInt8(mode, 8);

  return new TransactionInstruction({
    keys: [
      { pubkey: pool, isSigner: false, isWritable: false },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: binArray, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    programId: PROGRAM_ID,
    data,
  });
}

// ============================================================================
// Pool shift config patcher (directly writes shift fields into pool account)
// ============================================================================

export async function enablePoolShift(
  context: ProgramTestContext,
  pool: PublicKey,
  shiftEnabled: number = 1,
  shiftDefaultMode: number = 3,
  maxShiftBins: number = 4,
  shiftCooldownSlots: bigint = BigInt(0)
): Promise<void> {
  const acct = await context.banksClient.getAccount(pool);
  if (!acct) throw new Error("Pool account not found");
  const data = Buffer.from(acct.data);

  // Shift fields are at offsets (after 8-byte discriminator):
  // shift_enabled at disc(8) + 248 = 256
  // shift_default_mode at disc(8) + 249 = 257
  // max_shift_bins at disc(8) + 250 = 258
  // _shift_padding at disc(8) + 251..255
  // shift_cooldown_slots at disc(8) + 256 = 264
  data.writeUInt8(shiftEnabled, 8 + 248);
  data.writeUInt8(shiftDefaultMode, 8 + 249);
  data.writeUInt8(maxShiftBins, 8 + 250);
  data.writeBigUInt64LE(shiftCooldownSlots, 8 + 256);

  context.setAccount(pool, {
    lamports: acct.lamports,
    data,
    owner: acct.owner,
    executable: false,
  } as any);
}

// ============================================================================
// Account state decoders
// ============================================================================

export interface PoolState {
  authority: PublicKey;
  tokenMintX: PublicKey;
  tokenMintY: PublicKey;
  tokenVaultX: PublicKey;
  tokenVaultY: PublicKey;
  activeBinId: number;
  binStep: number;
  protocolFeeBps: number;
  lpFeeBps: number;
  totalLiquidityX: BN;
  totalLiquidityY: BN;
  feeGrowthGlobalX: BN;
  feeGrowthGlobalY: BN;
  protocolFeesX: BN;
  protocolFeesY: BN;
  isPaused: number;
  bump: number;
  shiftEnabled: number;
  shiftDefaultMode: number;
  maxShiftBins: number;
  shiftCooldownSlots: BN;
}

export function decodePoolState(data: Buffer): PoolState {
  // Skip 8-byte discriminator
  const d = data.subarray(8);
  return {
    authority: new PublicKey(d.subarray(0, 32)),
    tokenMintX: new PublicKey(d.subarray(32, 64)),
    tokenMintY: new PublicKey(d.subarray(64, 96)),
    tokenVaultX: new PublicKey(d.subarray(96, 128)),
    tokenVaultY: new PublicKey(d.subarray(128, 160)),
    activeBinId: d.readInt32LE(160),
    binStep: d.readUInt16LE(164),
    protocolFeeBps: d.readUInt16LE(166),
    lpFeeBps: d.readUInt16LE(168),
    // skip 6 bytes padding at offset 170
    totalLiquidityX: new BN(d.subarray(176, 184), "le"),
    totalLiquidityY: new BN(d.subarray(184, 192), "le"),
    feeGrowthGlobalX: new BN(d.subarray(192, 208), "le"),
    feeGrowthGlobalY: new BN(d.subarray(208, 224), "le"),
    protocolFeesX: new BN(d.subarray(224, 232), "le"),
    protocolFeesY: new BN(d.subarray(232, 240), "le"),
    isPaused: d.readUInt8(240),
    bump: d.readUInt8(241),
    // skip 6 bytes _padding2 at 242-247
    shiftEnabled: d.readUInt8(248),
    shiftDefaultMode: d.readUInt8(249),
    maxShiftBins: d.readUInt8(250),
    // skip 5 bytes _shift_padding at 251-255
    shiftCooldownSlots: new BN(d.subarray(256, 264), "le"),
  };
}

export interface BinData {
  liquidityX: BN;
  liquidityY: BN;
  feeGrowthX: BN;
  feeGrowthY: BN;
  shiftLiquidityX: BN;
  shiftLiquidityY: BN;
  totalShares: BN;
}

export interface BinArrayState {
  pool: PublicKey;
  index: number;
  bump: number;
  bins: BinData[];
  activeBins: BN;
}

export function decodeBinArray(data: Buffer): BinArrayState {
  const d = data.subarray(8);
  const pool = new PublicKey(d.subarray(0, 32));
  const index = d.readInt32LE(32);
  const bump = d.readUInt8(36);

  const bins: BinData[] = [];
  const binsOffset = 40; // after pool(32) + index(4) + bump(1) + padding(3)
  for (let i = 0; i < 64; i++) {
    const off = binsOffset + i * 80; // Bin is 80 bytes (64 + total_shares:8 + _bin_reserved:8)
    bins.push({
      liquidityX: new BN(d.subarray(off, off + 8), "le"),
      liquidityY: new BN(d.subarray(off + 8, off + 16), "le"),
      feeGrowthX: new BN(d.subarray(off + 16, off + 32), "le"),
      feeGrowthY: new BN(d.subarray(off + 32, off + 48), "le"),
      shiftLiquidityX: new BN(d.subarray(off + 48, off + 56), "le"),
      shiftLiquidityY: new BN(d.subarray(off + 56, off + 64), "le"),
      totalShares: new BN(d.subarray(off + 64, off + 72), "le"),
    });
  }

  // active_bins u64 at offset 5160 (= 40 + 64*80)
  const activeBins = new BN(d.subarray(5160, 5168), "le");

  return { pool, index, bump, bins, activeBins };
}

export interface TickMapState {
  pool: PublicKey;
  bitmap: BN[]; // 14 x u64
  bump: number;
}

export function decodeTickMap(data: Buffer): TickMapState {
  const d = data.subarray(8);
  const pool = new PublicKey(d.subarray(0, 32));

  const bitmap: BN[] = [];
  for (let i = 0; i < 14; i++) {
    const off = 32 + i * 8;
    bitmap.push(new BN(d.subarray(off, off + 8), "le"));
  }

  const bump = d.readUInt8(144);

  return { pool, bitmap, bump };
}

export interface PositionState {
  owner: PublicKey;
  pool: PublicKey;
  lowerBinId: number;
  upperBinId: number;
  liquidityX: BN[];
  liquidityY: BN[];
  /** @deprecated Alias for sum of liquidityX + liquidityY per bin */
  liquidityShares: BN[];
  feeCheckpointX: BN[];
  feeCheckpointY: BN[];
  feesOwedX: BN;
  feesOwedY: BN;
  bump: number;
  shiftMode: number;
}

export function decodePosition(data: Buffer): PositionState {
  const d = data.subarray(8);
  const owner = new PublicKey(d.subarray(0, 32));
  const pool = new PublicKey(d.subarray(32, 64));
  const lowerBinId = d.readInt32LE(64);
  const upperBinId = d.readInt32LE(68);

  // New layout: liquidity_x[64] at 72, liquidity_y[64] at 584
  const liquidityX: BN[] = [];
  for (let i = 0; i < 64; i++) {
    const off = 72 + i * 8;
    liquidityX.push(new BN(d.subarray(off, off + 8), "le"));
  }

  const liquidityY: BN[] = [];
  for (let i = 0; i < 64; i++) {
    const off = 584 + i * 8;
    liquidityY.push(new BN(d.subarray(off, off + 8), "le"));
  }

  // Compute legacy liquidityShares for backwards compat
  const liquidityShares = liquidityX.map((x, i) => x.add(liquidityY[i]));

  // Per-bin fee checkpoints: [u128; 64] at offset 1096 and 2120
  const feeCheckpointX: BN[] = [];
  for (let i = 0; i < 64; i++) {
    const off = 1096 + i * 16;
    feeCheckpointX.push(new BN(d.subarray(off, off + 16), "le"));
  }

  const feeCheckpointY: BN[] = [];
  for (let i = 0; i < 64; i++) {
    const off = 2120 + i * 16;
    feeCheckpointY.push(new BN(d.subarray(off, off + 16), "le"));
  }

  const feesOwedX = new BN(d.subarray(3144, 3152), "le");
  const feesOwedY = new BN(d.subarray(3152, 3160), "le");
  const bump = d.readUInt8(3160);
  const shiftMode = d.readUInt8(3161);

  return {
    owner,
    pool,
    lowerBinId,
    upperBinId,
    liquidityX,
    liquidityY,
    liquidityShares,
    feeCheckpointX,
    feeCheckpointY,
    feesOwedX,
    feesOwedY,
    bump,
    shiftMode,
  };
}

// ============================================================================
// Bitmap helpers (mirror Rust bitmap module for test assertions)
// ============================================================================

export function isBitmapBitSet(bitmap: BN[], bitIndex: number): boolean {
  const wordIndex = Math.floor(bitIndex / 64);
  const bitOffset = bitIndex % 64;
  if (wordIndex >= 14) return false;
  const word = bitmap[wordIndex];
  const mask = new BN(1).shln(bitOffset);
  return !word.and(mask).isZero();
}

/** Check if a bit is set in a BinArray's active_bins u64 bitmap. */
export function isActiveBinSet(activeBins: BN, bitIndex: number): boolean {
  if (bitIndex >= 64) return false;
  const mask = new BN(1).shln(bitIndex);
  return !activeBins.and(mask).isZero();
}

// ============================================================================
// BinArray pre-creation via setAccount
// ============================================================================

export function precreateBinArray(
  context: ProgramTestContext,
  pool: PublicKey,
  arrayIndex: number
): PublicKey {
  const [binArrayAddr] = getBinArrayAddress(pool, arrayIndex);

  // Build account data: 8-byte discriminator + 3176 bytes
  const data = Buffer.alloc(BIN_ARRAY_SIZE);
  const disc = getAccountDiscriminator("BinArray");
  disc.copy(data, 0);

  // Write pool pubkey at offset 8
  pool.toBuffer().copy(data, 8);
  // Write index (i32 LE) at offset 8+32 = 40
  data.writeInt32LE(arrayIndex, 40);
  // bump will be set to 0 (placeholder — the program only checks `pool` and `mut`)
  // bins and reserved are already zeroed

  // Compute rent-exempt lamports (approximation: data.length * 7 + baseline)
  // The rent is approximately 19.055 per byte + 890880 baseline (as of Solana 1.x)
  // For safety, let's use a generous amount
  const lamports = 1_000_000_000; // 1 SOL should be more than enough

  context.setAccount(binArrayAddr, {
    lamports,
    data,
    owner: PROGRAM_ID,
    executable: false,
  } as any);

  return binArrayAddr;
}

// ============================================================================
// Token account balance reader
// ============================================================================

export async function getTokenBalance(
  context: ProgramTestContext,
  tokenAccount: PublicKey
): Promise<bigint> {
  const acct = await context.banksClient.getAccount(tokenAccount);
  if (!acct) return BigInt(0);
  const data = Buffer.from(acct.data);
  // SPL token account layout: mint(32) + owner(32) + amount(u64 at offset 64)
  return data.readBigUInt64LE(64);
}

// ============================================================================
// Full pool initialization helper (3 steps)
// ============================================================================

export interface PoolSetup {
  mintX: Keypair;
  mintY: Keypair;
  pool: PublicKey;
  poolBump: number;
  tickMap: PublicKey;
  vaultX: PublicKey;
  vaultY: PublicKey;
  binArray: PublicKey;
}

export async function initializeFullPool(
  context: ProgramTestContext,
  payer: Keypair,
  binStep: number = 10,
  activeBinId: number = 0,
  protocolFeeBps: number = 10,
  lpFeeBps: number = 30
): Promise<PoolSetup> {
  // Create mints
  const mintX = await createMint(context, payer, payer.publicKey);
  const mintY = await createMint(context, payer, payer.publicKey);

  // Derive PDAs
  const [pool, poolBump] = getPoolAddress(
    mintX.publicKey,
    mintY.publicKey,
    binStep
  );
  const [tickMap] = getTickMapAddress(pool);
  const [vaultX] = getVaultXAddress(pool);
  const [vaultY] = getVaultYAddress(pool);

  // Step 1: Initialize pool
  const initPoolIx = buildInitializePoolIx(
    pool,
    mintX.publicKey,
    mintY.publicKey,
    payer.publicKey,
    binStep,
    activeBinId,
    protocolFeeBps,
    lpFeeBps
  );
  await sendTx(context, [initPoolIx], [payer]);

  // Step 2: Initialize tick map
  const initTickMapIx = buildInitializeTickMapIx(pool, tickMap, payer.publicKey);
  await sendTx(context, [initTickMapIx], [payer]);

  // Step 3: Initialize vaults
  const initVaultsIx = buildInitializeVaultsIx(
    pool,
    mintX.publicKey,
    mintY.publicKey,
    vaultX,
    vaultY,
    payer.publicKey
  );
  await sendTx(context, [initVaultsIx], [payer]);

  // Step 4: Initialize BinArray for array index 0 (covers bin_ids 0..63)
  const [binArray] = getBinArrayAddress(pool, 0);
  const initBinArrayIx = buildInitializeBinArrayIx(pool, binArray, payer.publicKey, 0);
  await sendTx(context, [initBinArrayIx], [payer]);

  return {
    mintX,
    mintY,
    pool,
    poolBump,
    tickMap,
    vaultX,
    vaultY,
    binArray,
  };
}

// ============================================================================
// User setup helper
// ============================================================================

export interface UserSetup {
  userTokenX: Keypair;
  userTokenY: Keypair;
}

export async function setupUserTokens(
  context: ProgramTestContext,
  payer: Keypair,
  mintX: PublicKey,
  mintY: PublicKey,
  owner: PublicKey,
  amountX: bigint = BigInt(1_000_000_000),
  amountY: bigint = BigInt(1_000_000_000)
): Promise<UserSetup> {
  const userTokenX = await createTokenAccount(context, payer, mintX, owner);
  const userTokenY = await createTokenAccount(context, payer, mintY, owner);

  if (amountX > BigInt(0)) {
    await mintTo(context, payer, mintX, userTokenX.publicKey, payer, amountX);
  }
  if (amountY > BigInt(0)) {
    await mintTo(context, payer, mintY, userTokenY.publicKey, payer, amountY);
  }

  return { userTokenX, userTokenY };
}
