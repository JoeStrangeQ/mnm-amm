import {
  AnchorProvider,
  BN,
  Program,
  type Idl,
} from "@coral-xyz/anchor";
import {
  ComputeBudgetProgram,
  PublicKey,
  SystemProgram,
  type TransactionSignature,
  Connection,
} from "@solana/web3.js";

import { PROGRAM_ID } from "./constants";
import {
  getPoolAddress,
  getTickMapAddress,
  getVaultAddress,
  getBinArrayAddress,
  getPositionAddress,
  binIdToBinArrayIndex,
} from "./pda";
import { MNM_IDL } from "./idl";
import type {
  PoolState,
  BinArray,
  Bin,
  TickMap,
  Position,
  LiquidityParam,
} from "./types";

/** SPL Token program ID (avoids requiring @solana/spl-token as a dependency). */
const TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
);

/** SPL Token-2022 program ID. */
const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
);

/**
 * Detect whether a mint is SPL Token or Token-2022 by checking account owner.
 */
async function getTokenProgramForMint(
  connection: Connection,
  mint: PublicKey
): Promise<PublicKey> {
  const info = await connection.getAccountInfo(mint);
  if (!info) throw new Error(`Mint account not found: ${mint.toBase58()}`);
  if (info.owner.equals(TOKEN_2022_PROGRAM_ID)) return TOKEN_2022_PROGRAM_ID;
  return TOKEN_PROGRAM_ID;
}

/**
 * Optional transaction configuration for priority fees and compute budget.
 *
 * When provided to a transaction method, ComputeBudgetProgram instructions
 * are prepended to the transaction before sending.
 */
export interface TxOptions {
  /** Compute unit limit for the transaction. */
  computeUnitLimit?: number;
  /** Price per compute unit in microlamports (priority fee). */
  computeUnitPrice?: number;
}

/**
 * MnmClient provides a high-level TypeScript interface to the MnM AMM
 * on-chain program.
 *
 * It wraps Anchor's Program abstraction with an inline IDL (since anchor build
 * cannot generate the IDL due to proc-macro2 compatibility issues). All PDA
 * derivation, instruction construction, and account deserialization is handled
 * internally.
 *
 * @example
 * ```ts
 * import { AnchorProvider, Wallet } from "@coral-xyz/anchor";
 * import { Connection, Keypair } from "@solana/web3.js";
 * import { MnmClient } from "@mnm-amm/sdk";
 *
 * const connection = new Connection("http://localhost:8899");
 * const wallet = new Wallet(Keypair.generate());
 * const provider = new AnchorProvider(connection, wallet, {});
 * const client = new MnmClient(provider);
 *
 * // Initialize a new pool
 * const tx = await client.initializePool(mintX, mintY, 10, 0, 30, 20);
 * ```
 */
export class MnmClient {
  /** The Anchor program instance backed by the inline IDL. */
  public readonly program: Program<Idl>;

  /** The Anchor provider (connection + wallet). */
  public readonly provider: AnchorProvider;

  /** The on-chain program ID. */
  public readonly programId: PublicKey;

  /**
   * Create a new MnmClient.
   *
   * @param provider - Anchor provider with connection and wallet
   * @param programId - Override program ID (defaults to mainnet MnM AMM).
   *   Note: if overriding, you should also provide a custom IDL with the
   *   matching address field.
   */
  constructor(provider: AnchorProvider, programId?: PublicKey) {
    this.provider = provider;

    // If a custom programId is provided, patch the IDL address field
    let idl = MNM_IDL;
    if (programId) {
      idl = { ...MNM_IDL, address: programId.toBase58() } as Idl;
    }

    this.program = new Program<Idl>(idl, provider);
    this.programId = programId ?? PROGRAM_ID;
  }

  /**
   * Send a transaction with optional compute budget instructions prepended.
   *
   * When txOptions is undefined the method builder's `.rpc()` is used directly
   * (preserving backward-compatible behavior).  When txOptions is provided the
   * transaction is built, compute budget instructions are prepended, and it is
   * sent via `provider.sendAndConfirm()`.
   */
  private async sendTx(
    methodBuilder: any,
    txOptions?: TxOptions
  ): Promise<string> {
    if (!txOptions) {
      return methodBuilder.rpc();
    }

    const tx = await methodBuilder.transaction();

    if (txOptions.computeUnitLimit !== undefined) {
      tx.instructions.unshift(
        ComputeBudgetProgram.setComputeUnitLimit({
          units: txOptions.computeUnitLimit,
        })
      );
    }
    if (txOptions.computeUnitPrice !== undefined) {
      tx.instructions.unshift(
        ComputeBudgetProgram.setComputeUnitPrice({
          microLamports: txOptions.computeUnitPrice,
        })
      );
    }

    return this.provider.sendAndConfirm(tx);
  }

  /**
   * Wait for a transaction to reach 'confirmed' commitment.
   *
   * @param signature - Transaction signature to confirm
   * @returns The confirmed transaction signature
   */
  async confirmTransaction(signature: TransactionSignature): Promise<TransactionSignature> {
    const latestBlockhash = await this.provider.connection.getLatestBlockhash("confirmed");
    await this.provider.connection.confirmTransaction(
      { signature, ...latestBlockhash },
      "confirmed"
    );
    return signature;
  }

  // ---------------------------------------------------------------------------
  // Pool Initialization (5-step process)
  // ---------------------------------------------------------------------------

  /**
   * Initialize a new liquidity pool.
   *
   * This is step 1 of 5. After this, call {@link initializeTickMap},
   * {@link initializeVaults}, {@link initializeBinArray}, and
   * {@link initializePosition} to complete pool setup.
   *
   * @param mintX - Token X mint address
   * @param mintY - Token Y mint address
   * @param binStep - Bin step in basis points (1-500)
   * @param activeBinId - Initial active bin ID (determines starting price)
   * @param protocolFeeBps - Protocol fee in basis points (< 1000)
   * @param lpFeeBps - LP fee in basis points (< 1000)
   * @returns Transaction signature
   */
  async initializePool(
    mintX: PublicKey,
    mintY: PublicKey,
    binStep: number,
    activeBinId: number,
    protocolFeeBps: number,
    lpFeeBps: number,
    txOptions?: TxOptions
  ): Promise<string> {
    const [pool] = getPoolAddress(mintX, mintY, binStep, this.programId);

    const [tpX, tpY] = await Promise.all([
      getTokenProgramForMint(this.provider.connection, mintX),
      getTokenProgramForMint(this.provider.connection, mintY),
    ]);

    return this.sendTx(
      this.program.methods
        .initializePool(binStep, activeBinId, protocolFeeBps, lpFeeBps)
        .accounts({
          pool,
          tokenMintX: mintX,
          tokenMintY: mintY,
          tokenProgramX: tpX,
          tokenProgramY: tpY,
          authority: this.provider.wallet.publicKey,
          systemProgram: SystemProgram.programId,
        }),
      txOptions
    );
  }

  /**
   * Initialize the tick map for a pool.
   *
   * Step 2 of 3 in pool setup. The tick map provides O(1) active bin lookups.
   * Must be called by the pool authority.
   *
   * @param pool - Pool public key
   * @returns Transaction signature
   */
  async initializeTickMap(pool: PublicKey, txOptions?: TxOptions): Promise<string> {
    const [tickMap] = getTickMapAddress(pool, this.programId);

    return this.sendTx(
      this.program.methods
        .initializeTickMap()
        .accounts({
          pool,
          tickMap,
          authority: this.provider.wallet.publicKey,
          systemProgram: SystemProgram.programId,
        }),
      txOptions
    );
  }

  /**
   * Initialize token vaults for a pool.
   *
   * Step 3 of 3 in pool setup. Creates PDA-owned SPL token accounts
   * for holding pool liquidity. Must be called by the pool authority.
   *
   * @param pool - Pool public key
   * @param mintX - Token X mint address
   * @param mintY - Token Y mint address
   * @returns Transaction signature
   */
  async initializeVaults(
    pool: PublicKey,
    mintX: PublicKey,
    mintY: PublicKey,
    txOptions?: TxOptions
  ): Promise<string> {
    const [tokenVaultX] = getVaultAddress(pool, true, this.programId);
    const [tokenVaultY] = getVaultAddress(pool, false, this.programId);

    const [tpX, tpY] = await Promise.all([
      getTokenProgramForMint(this.provider.connection, mintX),
      getTokenProgramForMint(this.provider.connection, mintY),
    ]);

    return this.sendTx(
      this.program.methods
        .initializeVaults()
        .accounts({
          pool,
          tokenMintX: mintX,
          tokenMintY: mintY,
          tokenVaultX,
          tokenVaultY,
          authority: this.provider.wallet.publicKey,
          tokenProgramX: tpX,
          tokenProgramY: tpY,
          systemProgram: SystemProgram.programId,
        }),
      txOptions
    );
  }

  /**
   * Initialize a bin array for a pool.
   *
   * Step 4 of 5 in pool setup. Bin arrays hold the actual liquidity bins.
   * Each bin array covers {@link BINS_PER_ARRAY} (64) bins. Must be called
   * by the pool authority before adding liquidity to bins in this array.
   *
   * @param pool - Pool public key
   * @param index - Bin array index (signed i32, e.g. 0 for bins 0-63)
   * @returns Transaction signature
   */
  async initializeBinArray(pool: PublicKey, index: number, txOptions?: TxOptions): Promise<string> {
    const [binArray] = getBinArrayAddress(pool, index, this.programId);

    return this.sendTx(
      this.program.methods
        .initializeBinArray(index)
        .accounts({
          pool,
          binArray,
          authority: this.provider.wallet.publicKey,
          systemProgram: SystemProgram.programId,
        }),
      txOptions
    );
  }

  /**
   * Initialize a position for an LP.
   *
   * Step 5 of 5 in pool setup. Must be called before {@link addLiquidity}.
   * The position PDA is derived from pool, owner, and lower bin ID.
   *
   * @param pool - Pool public key
   * @param lowerBinId - Lower bound bin ID for the position
   * @returns Transaction signature
   */
  async initializePosition(
    pool: PublicKey,
    lowerBinId: number,
    txOptions?: TxOptions
  ): Promise<string> {
    const [position] = getPositionAddress(
      pool,
      this.provider.wallet.publicKey,
      lowerBinId,
      this.programId
    );

    return this.sendTx(
      this.program.methods
        .initializePosition(lowerBinId)
        .accounts({
          pool,
          position,
          owner: this.provider.wallet.publicKey,
          systemProgram: SystemProgram.programId,
        }),
      txOptions
    );
  }

  /**
   * Build a single Transaction that initializes a pool with tick map,
   * vaults, and a bin array — all in one wallet approval.
   *
   * @returns { transaction, pool } — the built Transaction and the derived pool address
   */
  async buildCreatePoolTransaction(
    mintX: PublicKey,
    mintY: PublicKey,
    binStep: number,
    activeBinId: number,
    protocolFeeBps: number,
    lpFeeBps: number,
    binArrayIndex: number = 0,
    txOptions?: TxOptions
  ): Promise<{ transaction: any; pool: PublicKey }> {
    const { Transaction } = await import("@solana/web3.js");

    const [pool] = getPoolAddress(mintX, mintY, binStep, this.programId);
    const [tickMap] = getTickMapAddress(pool, this.programId);
    const [tokenVaultX] = getVaultAddress(pool, true, this.programId);
    const [tokenVaultY] = getVaultAddress(pool, false, this.programId);
    const [binArray] = getBinArrayAddress(pool, binArrayIndex, this.programId);

    const [tpX, tpY] = await Promise.all([
      getTokenProgramForMint(this.provider.connection, mintX),
      getTokenProgramForMint(this.provider.connection, mintY),
    ]);

    const tx = new Transaction();

    // Compute budget — 4 instructions need more CU
    tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }));
    if (txOptions?.computeUnitPrice !== undefined) {
      tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: txOptions.computeUnitPrice }));
    }

    // 1. initializePool
    const initPoolIx = await this.program.methods
      .initializePool(binStep, activeBinId, protocolFeeBps, lpFeeBps)
      .accounts({
        pool,
        tokenMintX: mintX,
        tokenMintY: mintY,
        tokenProgramX: tpX,
        tokenProgramY: tpY,
        authority: this.provider.wallet.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    tx.add(initPoolIx);

    // 2. initializeTickMap
    const initTickMapIx = await this.program.methods
      .initializeTickMap()
      .accounts({
        pool,
        tickMap,
        authority: this.provider.wallet.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    tx.add(initTickMapIx);

    // 3. initializeVaults
    const initVaultsIx = await this.program.methods
      .initializeVaults()
      .accounts({
        pool,
        tokenMintX: mintX,
        tokenMintY: mintY,
        tokenVaultX,
        tokenVaultY,
        authority: this.provider.wallet.publicKey,
        tokenProgramX: tpX,
        tokenProgramY: tpY,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    tx.add(initVaultsIx);

    // 4. initializeBinArray
    const initBinArrayIx = await this.program.methods
      .initializeBinArray(binArrayIndex)
      .accounts({
        pool,
        binArray,
        authority: this.provider.wallet.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    tx.add(initBinArrayIx);

    return { transaction: tx, pool };
  }

  /**
   * Convenience method: initialize a pool with vaults and a bin array
   * in a single transaction (one wallet approval).
   *
   * @returns Pool public key
   */
  async createPool(
    mintX: PublicKey,
    mintY: PublicKey,
    binStep: number,
    activeBinId: number,
    protocolFeeBps: number,
    lpFeeBps: number,
    binArrayIndex: number = 0,
    txOptions?: TxOptions
  ): Promise<PublicKey> {
    const { transaction, pool } = await this.buildCreatePoolTransaction(
      mintX, mintY, binStep, activeBinId, protocolFeeBps, lpFeeBps,
      binArrayIndex, txOptions
    );

    await this.provider.sendAndConfirm(transaction);
    return pool;
  }

  // ---------------------------------------------------------------------------
  // Liquidity Management
  // ---------------------------------------------------------------------------

  /**
   * Add concentrated liquidity to specified bins.
   *
   * The position must be initialized first via {@link initializePosition}.
   * All bins in the liquidity params must belong to the same BinArray.
   *
   * @param pool - Pool public key
   * @param binArrayIndex - BinArray index (use {@link binIdToBinArrayIndex})
   * @param liquidityParams - Array of {binId, amountX, amountY} deposits
   * @param positionLowerBinId - Lower bin ID for the position PDA seed
   * @param userTokenX - User's token X account
   * @param userTokenY - User's token Y account
   * @returns Transaction signature
   */
  async addLiquidity(
    pool: PublicKey,
    binArrayIndex: number,
    liquidityParams: LiquidityParam[],
    positionLowerBinId: number,
    userTokenX: PublicKey,
    userTokenY: PublicKey,
    mintX: PublicKey,
    mintY: PublicKey,
    tokenProgramX: PublicKey = TOKEN_PROGRAM_ID,
    tokenProgramY: PublicKey = TOKEN_PROGRAM_ID,
    txOptions?: TxOptions
  ): Promise<string> {
    const [tickMap] = getTickMapAddress(pool, this.programId);
    const [binArray] = getBinArrayAddress(pool, binArrayIndex, this.programId);
    const [position] = getPositionAddress(
      pool,
      this.provider.wallet.publicKey,
      positionLowerBinId,
      this.programId
    );
    const [tokenVaultX] = getVaultAddress(pool, true, this.programId);
    const [tokenVaultY] = getVaultAddress(pool, false, this.programId);

    // Convert LiquidityParam to the format Anchor expects (snake_case)
    const params = liquidityParams.map((p) => ({
      binId: p.binId,
      amountX: p.amountX,
      amountY: p.amountY,
    }));

    return this.sendTx(
      this.program.methods
        .addLiquidity(params)
        .accounts({
          pool,
          tickMap,
          binArray,
          position,
          tokenMintX: mintX,
          tokenMintY: mintY,
          tokenVaultX,
          tokenVaultY,
          userTokenX,
          userTokenY,
          owner: this.provider.wallet.publicKey,
          tokenProgramX,
          tokenProgramY,
        }),
      txOptions
    );
  }

  /**
   * Remove liquidity from a position.
   *
   * Withdraws the specified share amounts from the given bins and transfers
   * the proportional token amounts back to the user.
   *
   * @param pool - Pool public key
   * @param binArrayIndex - BinArray index containing the target bins
   * @param positionLowerBinId - Lower bin ID of the position PDA
   * @param binIds - Bin IDs to withdraw from
   * @param amounts - Share amounts to withdraw from each bin (parallel arrays)
   * @param userTokenX - User's token X account
   * @param userTokenY - User's token Y account
   * @returns Transaction signature
   */
  async removeLiquidity(
    pool: PublicKey,
    binArrayIndex: number,
    positionLowerBinId: number,
    binIds: number[],
    amounts: BN[],
    userTokenX: PublicKey,
    userTokenY: PublicKey,
    mintX: PublicKey,
    mintY: PublicKey,
    tokenProgramX: PublicKey = TOKEN_PROGRAM_ID,
    tokenProgramY: PublicKey = TOKEN_PROGRAM_ID,
    txOptions?: TxOptions
  ): Promise<string> {
    const [tickMap] = getTickMapAddress(pool, this.programId);
    const [binArray] = getBinArrayAddress(pool, binArrayIndex, this.programId);
    const [position] = getPositionAddress(
      pool,
      this.provider.wallet.publicKey,
      positionLowerBinId,
      this.programId
    );
    const [tokenVaultX] = getVaultAddress(pool, true, this.programId);
    const [tokenVaultY] = getVaultAddress(pool, false, this.programId);

    return this.sendTx(
      this.program.methods
        .removeLiquidity(binIds, amounts)
        .accounts({
          pool,
          tickMap,
          binArray,
          position,
          tokenMintX: mintX,
          tokenMintY: mintY,
          tokenVaultX,
          tokenVaultY,
          userTokenX,
          userTokenY,
          owner: this.provider.wallet.publicKey,
          tokenProgramX,
          tokenProgramY,
        }),
      txOptions
    );
  }

  // ---------------------------------------------------------------------------
  // Swap
  // ---------------------------------------------------------------------------

  /**
   * Execute a token swap through the pool's concentrated liquidity bins.
   *
   * The swap traverses bins starting from the active bin, crossing up to
   * {@link MAX_BIN_CROSSINGS} bins if necessary to fill the order.
   *
   * @param pool - Pool public key
   * @param binArrayIndex - BinArray index containing the active bin
   * @param amountIn - Amount of input token to swap
   * @param minAmountOut - Minimum acceptable output (slippage protection)
   * @param swapXtoY - Direction: true = sell token X for Y, false = sell Y for X
   * @param userTokenIn - User's input token account
   * @param userTokenOut - User's output token account
   * @returns Transaction signature
   */
  async swap(
    pool: PublicKey,
    binArrayIndex: number,
    amountIn: BN,
    minAmountOut: BN,
    swapXtoY: boolean,
    userTokenIn: PublicKey,
    userTokenOut: PublicKey,
    mintX: PublicKey,
    mintY: PublicKey,
    tokenProgramIn: PublicKey = TOKEN_PROGRAM_ID,
    tokenProgramOut: PublicKey = TOKEN_PROGRAM_ID,
    txOptions?: TxOptions
  ): Promise<string> {
    const [tickMap] = getTickMapAddress(pool, this.programId);
    const [binArray] = getBinArrayAddress(pool, binArrayIndex, this.programId);
    const [tokenVaultX] = getVaultAddress(pool, true, this.programId);
    const [tokenVaultY] = getVaultAddress(pool, false, this.programId);

    return this.sendTx(
      this.program.methods
        .swap(amountIn, minAmountOut, swapXtoY)
        .accounts({
          pool,
          tickMap,
          binArray,
          tokenMintX: mintX,
          tokenMintY: mintY,
          tokenVaultX,
          tokenVaultY,
          userTokenIn,
          userTokenOut,
          user: this.provider.wallet.publicKey,
          tokenProgramIn,
          tokenProgramOut,
        }),
      txOptions
    );
  }

  // ---------------------------------------------------------------------------
  // Fee Claims
  // ---------------------------------------------------------------------------

  /**
   * Claim accumulated trading fees from a position.
   *
   * H-05 fix: Uses per-bin fee growth accumulators from the BinArray
   * instead of global pool-level accumulators. Requires the BinArray
   * that covers the position's bin range.
   *
   * @param pool - Pool public key
   * @param binArrayIndex - BinArray index covering the position's bins
   * @param positionLowerBinId - Lower bin ID of the position PDA
   * @param userTokenX - User's token X account to receive fees
   * @param userTokenY - User's token Y account to receive fees
   * @returns Transaction signature
   */
  async claimFees(
    pool: PublicKey,
    binArrayIndex: number,
    positionLowerBinId: number,
    userTokenX: PublicKey,
    userTokenY: PublicKey,
    mintX: PublicKey,
    mintY: PublicKey,
    tokenProgramX: PublicKey = TOKEN_PROGRAM_ID,
    tokenProgramY: PublicKey = TOKEN_PROGRAM_ID,
    txOptions?: TxOptions
  ): Promise<string> {
    const [position] = getPositionAddress(
      pool,
      this.provider.wallet.publicKey,
      positionLowerBinId,
      this.programId
    );
    const [binArray] = getBinArrayAddress(pool, binArrayIndex, this.programId);
    const [tokenVaultX] = getVaultAddress(pool, true, this.programId);
    const [tokenVaultY] = getVaultAddress(pool, false, this.programId);

    return this.sendTx(
      this.program.methods
        .claimFees()
        .accounts({
          pool,
          position,
          binArray,
          tokenMintX: mintX,
          tokenMintY: mintY,
          tokenVaultX,
          tokenVaultY,
          userTokenX,
          userTokenY,
          owner: this.provider.wallet.publicKey,
          tokenProgramX,
          tokenProgramY,
        }),
      txOptions
    );
  }

  // ---------------------------------------------------------------------------
  // Move Liquidity (Dynamic Bin Shifting)
  // ---------------------------------------------------------------------------

  /**
   * Move liquidity between bins within the same BinArray.
   *
   * This is the core of MnM's "dynamic bin shifting" engine. It allows
   * repositioning liquidity without withdraw/re-deposit, maintaining the
   * same position PDA.
   *
   * @param pool - Pool public key
   * @param binArrayIndex - BinArray index containing both source and dest bins
   * @param positionLowerBinId - Lower bin ID of the position PDA
   * @param sourceBins - Source bin IDs to move liquidity from
   * @param destBins - Destination bin IDs to move liquidity to (parallel array)
   * @param amounts - Share amounts to move from each source bin (parallel array)
   * @returns Transaction signature
   */
  async moveLiquidity(
    pool: PublicKey,
    binArrayIndex: number,
    positionLowerBinId: number,
    sourceBins: number[],
    destBins: number[],
    amounts: BN[],
    txOptions?: TxOptions
  ): Promise<string> {
    const [tickMap] = getTickMapAddress(pool, this.programId);
    const [binArray] = getBinArrayAddress(pool, binArrayIndex, this.programId);
    const [position] = getPositionAddress(
      pool,
      this.provider.wallet.publicKey,
      positionLowerBinId,
      this.programId
    );

    return this.sendTx(
      this.program.methods
        .moveLiquidity(sourceBins, destBins, amounts)
        .accounts({
          pool,
          tickMap,
          binArray,
          position,
          owner: this.provider.wallet.publicKey,
        }),
      txOptions
    );
  }

  // ---------------------------------------------------------------------------
  // Shift Mode
  // ---------------------------------------------------------------------------

  /**
   * Set or change the shift mode for a position.
   *
   * Controls whether the position's liquidity automatically follows the price
   * during bin crossings in swaps.
   *
   * @param pool - Pool public key
   * @param positionLowerBinId - Lower bin ID of the position PDA
   * @param mode - Shift mode: 0=static, 1=right, 2=left, 3=both
   * @returns Transaction signature
   */
  async setShiftMode(
    pool: PublicKey,
    positionLowerBinId: number,
    mode: number,
    txOptions?: TxOptions
  ): Promise<string> {
    const [position] = getPositionAddress(
      pool,
      this.provider.wallet.publicKey,
      positionLowerBinId,
      this.programId
    );
    const binArrayIndex = binIdToBinArrayIndex(positionLowerBinId);
    const [binArray] = getBinArrayAddress(pool, binArrayIndex, this.programId);

    return this.sendTx(
      this.program.methods
        .setShiftMode(mode)
        .accounts({
          pool,
          position,
          binArray,
          owner: this.provider.wallet.publicKey,
        }),
      txOptions
    );
  }

  // ---------------------------------------------------------------------------
  // Position Management
  // ---------------------------------------------------------------------------

  /**
   * Close an empty position and reclaim rent.
   *
   * The position must have zero liquidity shares and zero unclaimed fees.
   * Rent is refunded to the position owner.
   *
   * @param pool - Pool public key
   * @param positionLowerBinId - Lower bin ID of the position PDA
   * @returns Transaction signature
   */
  async closePosition(
    pool: PublicKey,
    positionLowerBinId: number,
    txOptions?: TxOptions
  ): Promise<string> {
    const [position] = getPositionAddress(
      pool,
      this.provider.wallet.publicKey,
      positionLowerBinId,
      this.programId
    );

    return this.sendTx(
      this.program.methods
        .closePosition()
        .accounts({
          pool,
          position,
          owner: this.provider.wallet.publicKey,
        }),
      txOptions
    );
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  /**
   * Configure bin shifting parameters for a pool (authority only).
   *
   * @param pool - Pool public key
   * @param shiftEnabled - 0=disabled, 1=enabled
   * @param shiftDefaultMode - Default shift mode (0=static, 1=right, 2=left, 3=both)
   * @param maxShiftBins - Max bins shifted per bin crossing
   * @param shiftCooldownSlots - Min slots between shifts (0=no cooldown)
   * @returns Transaction signature
   */
  async configureShift(
    pool: PublicKey,
    shiftEnabled: number,
    shiftDefaultMode: number,
    maxShiftBins: number,
    shiftCooldownSlots: BN,
    txOptions?: TxOptions
  ): Promise<string> {
    return this.sendTx(
      this.program.methods
        .configureShift(shiftEnabled, shiftDefaultMode, maxShiftBins, shiftCooldownSlots)
        .accounts({
          pool,
          authority: this.provider.wallet.publicKey,
        }),
      txOptions
    );
  }

  /**
   * Pause the pool (authority only). Blocks swaps, adds, and moves.
   *
   * @param pool - Pool public key
   * @returns Transaction signature
   */
  async pausePool(pool: PublicKey, txOptions?: TxOptions): Promise<string> {
    return this.sendTx(
      this.program.methods
        .pausePool()
        .accounts({
          pool,
          authority: this.provider.wallet.publicKey,
        }),
      txOptions
    );
  }

  /**
   * Unpause the pool (authority only).
   *
   * @param pool - Pool public key
   * @returns Transaction signature
   */
  async unpausePool(pool: PublicKey, txOptions?: TxOptions): Promise<string> {
    return this.sendTx(
      this.program.methods
        .unpausePool()
        .accounts({
          pool,
          authority: this.provider.wallet.publicKey,
        }),
      txOptions
    );
  }

  /**
   * Claim accumulated protocol fees (authority only).
   *
   * @param pool - Pool public key
   * @param recipientX - Recipient token X account
   * @param recipientY - Recipient token Y account
   * @returns Transaction signature
   */
  async claimProtocolFees(
    pool: PublicKey,
    recipientX: PublicKey,
    recipientY: PublicKey,
    mintX: PublicKey,
    mintY: PublicKey,
    tokenProgramX: PublicKey = TOKEN_PROGRAM_ID,
    tokenProgramY: PublicKey = TOKEN_PROGRAM_ID,
    txOptions?: TxOptions
  ): Promise<string> {
    const [tokenVaultX] = getVaultAddress(pool, true, this.programId);
    const [tokenVaultY] = getVaultAddress(pool, false, this.programId);

    return this.sendTx(
      this.program.methods
        .claimProtocolFees()
        .accounts({
          pool,
          tokenMintX: mintX,
          tokenMintY: mintY,
          tokenVaultX,
          tokenVaultY,
          recipientX,
          recipientY,
          authority: this.provider.wallet.publicKey,
          tokenProgramX,
          tokenProgramY,
        }),
      txOptions
    );
  }

  // ---------------------------------------------------------------------------
  // Account Fetching & Deserialization
  // ---------------------------------------------------------------------------

  /**
   * Fetch and deserialize a PoolState account.
   *
   * @param pool - Pool public key
   * @returns Deserialized PoolState
   * @throws If the account does not exist or cannot be deserialized
   */
  async fetchPool(pool: PublicKey): Promise<PoolState> {
    // Anchor 0.30.x camelCases the account name from the IDL
    const raw = await (this.program.account as any).poolState.fetch(pool);
    return deserializePoolState(raw);
  }

  /**
   * Fetch and deserialize a BinArray account.
   *
   * @param address - BinArray account address (use {@link getBinArrayAddress})
   * @returns Deserialized BinArray
   * @throws If the account does not exist or cannot be deserialized
   */
  async fetchBinArray(address: PublicKey): Promise<BinArray> {
    const raw = await (this.program.account as any).binArray.fetch(address);
    return deserializeBinArray(raw);
  }

  /**
   * Fetch and deserialize a BinArray by pool and array index.
   *
   * Convenience wrapper that derives the PDA internally.
   *
   * @param pool - Pool public key
   * @param index - BinArray index (signed i32)
   * @returns Deserialized BinArray
   */
  async fetchBinArrayByIndex(
    pool: PublicKey,
    index: number
  ): Promise<BinArray> {
    const [address] = getBinArrayAddress(pool, index, this.programId);
    return this.fetchBinArray(address);
  }

  /**
   * Fetch all BinArrays for a pool.
   */
  async fetchAllBinArrays(
    pool: PublicKey
  ): Promise<Array<{ index: number; binArray: BinArray }>> {
    const accounts = await (this.program.account as any).binArray.all([
      {
        memcmp: {
          offset: 8, // After discriminator: pool field
          bytes: pool.toBase58(),
        },
      },
    ]);
    return accounts.map((a: any) => ({
      index: a.account.index as number,
      binArray: deserializeBinArray(a.account),
    }));
  }

  /**
   * Fetch and deserialize a TickMap account.
   *
   * @param pool - Pool public key
   * @returns Deserialized TickMap
   * @throws If the account does not exist or cannot be deserialized
   */
  async fetchTickMap(pool: PublicKey): Promise<TickMap> {
    const [address] = getTickMapAddress(pool, this.programId);
    const raw = await (this.program.account as any).tickMap.fetch(address);
    return deserializeTickMap(raw);
  }

  /**
   * Fetch and deserialize a Position account.
   *
   * @param address - Position account address (use {@link getPositionAddress})
   * @returns Deserialized Position
   * @throws If the account does not exist or cannot be deserialized
   */
  async fetchPosition(address: PublicKey): Promise<Position> {
    const accountInfo = await this.provider.connection.getAccountInfo(address);
    if (!accountInfo) throw new Error(`Position account not found: ${address.toBase58()}`);
    return deserializePositionRaw(accountInfo.data as Buffer);
  }

  /**
   * Fetch a position by pool, owner, and lower bin ID.
   *
   * Convenience wrapper that derives the PDA internally.
   *
   * @param pool - Pool public key
   * @param owner - Position owner public key
   * @param lowerBinId - Lower bound bin ID of the position
   * @returns Deserialized Position
   */
  async fetchPositionByParams(
    pool: PublicKey,
    owner: PublicKey,
    lowerBinId: number
  ): Promise<Position> {
    const [address] = getPositionAddress(
      pool,
      owner,
      lowerBinId,
      this.programId
    );
    return this.fetchPosition(address);
  }

  /**
   * Fetch all positions owned by a given wallet for a specific pool.
   *
   * Uses Anchor's getProgramAccounts filter to find all Position accounts
   * matching the pool and owner.
   *
   * @param pool - Pool public key
   * @param owner - Position owner public key
   * @returns Array of deserialized Positions with their addresses
   */
  async fetchPositionsByOwner(
    pool: PublicKey,
    owner: PublicKey
  ): Promise<Array<{ address: PublicKey; account: Position }>> {
    // Query both v1 (3176) and v2 (3824) position sizes
    const POSITION_V1_SIZE = 8 + 3168;
    const POSITION_V2_SIZE = 8 + 3816;
    const commonFilters = [
      { memcmp: { offset: 8, bytes: owner.toBase58() } },
      { memcmp: { offset: 8 + 32, bytes: pool.toBase58() } },
    ];

    const [v1Accounts, v2Accounts] = await Promise.all([
      this.provider.connection.getProgramAccounts(this.programId, {
        filters: [{ dataSize: POSITION_V1_SIZE }, ...commonFilters],
      }),
      this.provider.connection.getProgramAccounts(this.programId, {
        filters: [{ dataSize: POSITION_V2_SIZE }, ...commonFilters],
      }),
    ]);

    const allAccounts = [...v1Accounts, ...v2Accounts];
    return allAccounts.map((a) => ({
      address: a.pubkey,
      account: deserializePositionRaw(a.account.data),
    }));
  }

  /**
   * Fetch ALL positions in a pool (across all owners).
   *
   * @param pool - Pool public key
   * @returns Array of deserialized Positions with their addresses
   */
  async fetchPositionsByPool(
    pool: PublicKey,
  ): Promise<Array<{ address: PublicKey; account: Position }>> {
    const POSITION_V1_SIZE = 8 + 3168;
    const POSITION_V2_SIZE = 8 + 3816;
    const poolFilter = { memcmp: { offset: 8 + 32, bytes: pool.toBase58() } };

    const [v1Accounts, v2Accounts] = await Promise.all([
      this.provider.connection.getProgramAccounts(this.programId, {
        filters: [{ dataSize: POSITION_V1_SIZE }, poolFilter],
      }),
      this.provider.connection.getProgramAccounts(this.programId, {
        filters: [{ dataSize: POSITION_V2_SIZE }, poolFilter],
      }),
    ]);

    const allAccounts = [...v1Accounts, ...v2Accounts];
    return allAccounts.map((a) => ({
      address: a.pubkey,
      account: deserializePositionRaw(a.account.data),
    }));
  }

  // ---------------------------------------------------------------------------
  // Pool & Position Discovery
  // ---------------------------------------------------------------------------

  /**
   * Fetch all MnM pools from the program.
   *
   * Uses getProgramAccounts with the PoolState account discriminator
   * to discover all pools. For large deployments, consider caching
   * or using an indexer.
   *
   * @returns Array of pool addresses and their deserialized state
   */
  async fetchAllPools(): Promise<Array<{ address: PublicKey; account: PoolState }>> {
    const accounts = await (this.program.account as any).poolState.all();
    return accounts.map((a: any) => ({
      address: a.publicKey,
      account: deserializePoolState(a.account),
    }));
  }

  /**
   * Fetch all pools for a specific token pair.
   *
   * Filters by both token mint addresses using memcmp filters.
   * Returns pools with different bin steps for the same pair.
   *
   * @param mintX - Token X mint address
   * @param mintY - Token Y mint address
   * @returns Array of matching pools
   */
  async fetchPoolsByTokenPair(
    mintX: PublicKey,
    mintY: PublicKey
  ): Promise<Array<{ address: PublicKey; account: PoolState }>> {
    const accounts = await (this.program.account as any).poolState.all([
      {
        memcmp: {
          offset: 8 + 32, // After discriminator + authority: tokenMintX
          bytes: mintX.toBase58(),
        },
      },
      {
        memcmp: {
          offset: 8 + 32 + 32, // After discriminator + authority + tokenMintX: tokenMintY
          bytes: mintY.toBase58(),
        },
      },
    ]);
    return accounts.map((a: any) => ({
      address: a.publicKey,
      account: deserializePoolState(a.account),
    }));
  }

  /**
   * Fetch all positions owned by a wallet across ALL pools.
   *
   * Unlike fetchPositionsByOwner which requires a specific pool,
   * this discovers positions across all MnM pools.
   *
   * @param owner - Position owner public key
   * @returns Array of positions with their addresses and pool info
   */
  async fetchAllPositionsByOwner(
    owner: PublicKey
  ): Promise<Array<{ address: PublicKey; account: Position }>> {
    const POSITION_V1_SIZE = 8 + 3168;
    const POSITION_V2_SIZE = 8 + 3816;
    const ownerFilter = { memcmp: { offset: 8, bytes: owner.toBase58() } };

    const [v1Accounts, v2Accounts] = await Promise.all([
      this.provider.connection.getProgramAccounts(this.programId, {
        filters: [{ dataSize: POSITION_V1_SIZE }, ownerFilter],
      }),
      this.provider.connection.getProgramAccounts(this.programId, {
        filters: [{ dataSize: POSITION_V2_SIZE }, ownerFilter],
      }),
    ]);

    const allAccounts = [...v1Accounts, ...v2Accounts];
    return allAccounts.map((a) => ({
      address: a.pubkey,
      account: deserializePositionRaw(a.account.data),
    }));
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * Get the BinArray index that contains the pool's current active bin.
   *
   * Fetches the pool state and computes the BinArray index from the active
   * bin ID. Useful for constructing swap and liquidity transactions.
   *
   * @param pool - Pool public key
   * @returns BinArray index (signed i32)
   */
  async getActiveBinArrayIndex(pool: PublicKey): Promise<number> {
    const poolState = await this.fetchPool(pool);
    return binIdToBinArrayIndex(poolState.activeBinId);
  }

  /**
   * Get the current price of a pool as a Q64.64 fixed-point BN.
   *
   * Fetches the pool's active bin ID and bin step, then computes
   * the price using the Q64.64 math module.
   *
   * @param pool - Pool public key
   * @returns Object with activeBinId, binStep, and priceQ64
   */
  async getPoolPrice(
    pool: PublicKey
  ): Promise<{ activeBinId: number; binStep: number; priceQ64: BN }> {
    const { getPriceFromBinId } = await import("./math");
    const poolState = await this.fetchPool(pool);
    const priceQ64 = getPriceFromBinId(poolState.activeBinId, poolState.binStep);
    return {
      activeBinId: poolState.activeBinId,
      binStep: poolState.binStep,
      priceQ64,
    };
  }
}

// =============================================================================
// Deserialization Helpers
// =============================================================================
// Anchor 0.30.x auto-converts IDL snake_case names to camelCase in the
// deserialized output, so we can access fields in camelCase.

/**
 * Deserialize raw Anchor account data into a typed PoolState.
 */
function deserializePoolState(raw: any): PoolState {
  return {
    authority: raw.authority as PublicKey,
    tokenMintX: raw.tokenMintX as PublicKey,
    tokenMintY: raw.tokenMintY as PublicKey,
    tokenProgramX: raw.tokenProgramX as PublicKey,
    tokenProgramY: raw.tokenProgramY as PublicKey,
    tokenVaultX: raw.tokenVaultX as PublicKey,
    tokenVaultY: raw.tokenVaultY as PublicKey,
    activeBinId: raw.activeBinId as number,
    binStep: raw.binStep as number,
    protocolFeeBps: raw.protocolFeeBps as number,
    lpFeeBps: raw.lpFeeBps as number,
    totalLiquidityX: raw.totalLiquidityX as BN,
    totalLiquidityY: raw.totalLiquidityY as BN,
    feeGrowthGlobalX: raw.feeGrowthGlobalX as BN,
    feeGrowthGlobalY: raw.feeGrowthGlobalY as BN,
    protocolFeesX: raw.protocolFeesX as BN,
    protocolFeesY: raw.protocolFeesY as BN,
    isPaused: raw.isPaused !== 0,
    bump: raw.bump as number,
    shiftEnabled: raw.shiftEnabled as number,
    shiftDefaultMode: raw.shiftDefaultMode as number,
    maxShiftBins: raw.maxShiftBins as number,
    shiftCooldownSlots: raw.shiftCooldownSlots as BN,
    lastShiftSlot: (raw.lastShiftSlot ?? new BN(0)) as BN,
  };
}

/**
 * Deserialize raw Anchor account data into a typed Bin.
 */
function deserializeBin(raw: any): Bin {
  return {
    liquidityX: raw.liquidityX as BN,
    liquidityY: raw.liquidityY as BN,
    feeGrowthX: raw.feeGrowthX as BN,
    feeGrowthY: raw.feeGrowthY as BN,
    shiftLiquidityX: raw.shiftLiquidityX as BN,
    shiftLiquidityY: raw.shiftLiquidityY as BN,
    totalShares: raw.totalShares as BN,
  };
}

/**
 * Deserialize raw Anchor account data into a typed BinArray.
 */
function deserializeBinArray(raw: any): BinArray {
  const bins: Bin[] = (raw.bins as any[]).map(deserializeBin);
  return {
    pool: raw.pool as PublicKey,
    index: raw.index as number,
    bump: raw.bump as number,
    bins,
    activeBins: raw.activeBins as BN,
  };
}

/**
 * Deserialize raw Anchor account data into a typed TickMap.
 */
function deserializeTickMap(raw: any): TickMap {
  return {
    pool: raw.pool as PublicKey,
    bitmap: raw.bitmap as BN[],
    bump: raw.bump as number,
  };
}

/**
 * Deserialize raw Anchor account data into a typed Position.
 */
/**
 * Deserialize a Position from raw account data bytes (supports v1 and v2).
 */
function deserializePositionRaw(data: Buffer): Position {
  const D = 8; // discriminator
  const owner = new PublicKey(data.subarray(D, D + 32));
  const pool = new PublicKey(data.subarray(D + 32, D + 64));
  const lowerBinId = data.readInt32LE(D + 64);
  const upperBinId = data.readInt32LE(D + 68);

  const liquidityX: BN[] = [];
  const liquidityY: BN[] = [];
  const feeCheckpointX: BN[] = [];
  const feeCheckpointY: BN[] = [];
  const sharesPerBin: BN[] = [];
  const distributionWeights: number[] = [];

  for (let i = 0; i < 64; i++) {
    liquidityX.push(new BN(data.readBigUInt64LE(D + 72 + i * 8).toString()));
    liquidityY.push(new BN(data.readBigUInt64LE(D + 584 + i * 8).toString()));
    // fee checkpoints are u128 (16 bytes each)
    const fxOff = D + 1096 + i * 16;
    const fyOff = D + 2120 + i * 16;
    feeCheckpointX.push(new BN(Buffer.from(data.subarray(fxOff, fxOff + 16)).reverse()));
    feeCheckpointY.push(new BN(Buffer.from(data.subarray(fyOff, fyOff + 16)).reverse()));
  }

  const feesOwedX = new BN(data.readBigUInt64LE(D + 3144).toString());
  const feesOwedY = new BN(data.readBigUInt64LE(D + 3152).toString());
  const bump = data.readUInt8(D + 3160);
  const shiftMode = data.readUInt8(D + 3161);

  // v2 fields (offset 3168+) — only if account is large enough
  const isV2 = data.length >= D + 3816;
  if (isV2) {
    for (let i = 0; i < 64; i++) {
      sharesPerBin.push(new BN(data.readBigUInt64LE(D + 3168 + i * 8).toString()));
      distributionWeights.push(data.readUInt16LE(D + 3680 + i * 2));
    }
  } else {
    for (let i = 0; i < 64; i++) {
      sharesPerBin.push(new BN(0));
      distributionWeights.push(0);
    }
  }
  const centerBinId = isV2 ? data.readInt32LE(D + 3808) : 0;

  return {
    owner, pool, lowerBinId, upperBinId,
    liquidityX, liquidityY, feeCheckpointX, feeCheckpointY,
    feesOwedX, feesOwedY, bump, shiftMode,
    sharesPerBin, distributionWeights, centerBinId,
  };
}

function deserializePosition(raw: any): Position {
  return {
    owner: raw.owner as PublicKey,
    pool: raw.pool as PublicKey,
    lowerBinId: raw.lowerBinId as number,
    upperBinId: raw.upperBinId as number,
    liquidityX: raw.liquidityX as BN[],
    liquidityY: raw.liquidityY as BN[],
    feeCheckpointX: raw.feeCheckpointX as BN[],
    feeCheckpointY: raw.feeCheckpointY as BN[],
    feesOwedX: raw.feesOwedX as BN,
    feesOwedY: raw.feesOwedY as BN,
    bump: raw.bump as number,
    shiftMode: raw.shiftMode as number,
    sharesPerBin: (raw.sharesPerBin as BN[]) ?? Array(64).fill(new BN(0)),
    distributionWeights: (raw.distributionWeights as number[]) ?? Array(64).fill(0),
    centerBinId: (raw.centerBinId as number) ?? 0,
  };
}
