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

    return this.sendTx(
      this.program.methods
        .initializePool(binStep, activeBinId, protocolFeeBps, lpFeeBps)
        .accounts({
          pool,
          tokenMintX: mintX,
          tokenMintY: mintY,
          tokenProgramX: TOKEN_PROGRAM_ID,
          tokenProgramY: TOKEN_PROGRAM_ID,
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
          tokenProgramX: TOKEN_PROGRAM_ID,
          tokenProgramY: TOKEN_PROGRAM_ID,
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
    binArrayIndex?: number,
    txOptions?: TxOptions
  ): Promise<{ transaction: any; pool: PublicKey }> {
    // Default to the BinArray containing the active bin
    if (binArrayIndex === undefined) {
      binArrayIndex = binIdToBinArrayIndex(activeBinId);
    }
    const { Transaction } = await import("@solana/web3.js");

    const [pool] = getPoolAddress(mintX, mintY, binStep, this.programId);
    const [tickMap] = getTickMapAddress(pool, this.programId);
    const [tokenVaultX] = getVaultAddress(pool, true, this.programId);
    const [tokenVaultY] = getVaultAddress(pool, false, this.programId);
    const [binArray] = getBinArrayAddress(pool, binArrayIndex, this.programId);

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
        tokenProgramX: TOKEN_PROGRAM_ID,
        tokenProgramY: TOKEN_PROGRAM_ID,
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
        tokenProgramX: TOKEN_PROGRAM_ID,
        tokenProgramY: TOKEN_PROGRAM_ID,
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
    binArrayIndex?: number,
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

  /**
   * Permissionless crank shift — moves a position's liquidity to follow price
   * while preserving the original deposit distribution shape.
   *
   * @param pool - Pool public key
   * @param positionOwner - Owner of the position being shifted
   * @param positionLowerBinId - Current lower bin ID of the position
   * @param srcBinArrayIndex - BinArray index for current (source) bins
   * @param dstBinArrayIndex - BinArray index for shifted (destination) bins
   * @returns Transaction signature
   */
  async crankShift(
    pool: PublicKey,
    positionOwner: PublicKey,
    positionLowerBinId: number,
    binArrayIndex: number,
    tokenMintY: PublicKey,
    crankerTokenY: PublicKey,
    destBinArrayIndex?: number,
    txOptions?: TxOptions
  ): Promise<string> {
    const [position] = getPositionAddress(
      pool,
      positionOwner,
      positionLowerBinId,
      this.programId
    );
    const [binArray] = getBinArrayAddress(pool, binArrayIndex, this.programId);
    const [tickMap] = getTickMapAddress(pool, this.programId);
    const [tokenVaultY] = getVaultAddress(pool, false, this.programId);

    const remainingAccounts: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[] = [];
    if (destBinArrayIndex !== undefined && destBinArrayIndex !== binArrayIndex) {
      const [destBinArray] = getBinArrayAddress(pool, destBinArrayIndex, this.programId);
      remainingAccounts.push({ pubkey: destBinArray, isSigner: false, isWritable: true });
    }

    return this.sendTx(
      this.program.methods
        .crankShift()
        .accounts({
          pool,
          position,
          binArray,
          tickMap,
          tokenMintY,
          tokenVaultY,
          crankerTokenY,
          tokenProgramY: TOKEN_PROGRAM_ID,
          cranker: this.provider.wallet.publicKey,
        })
        .remainingAccounts(remainingAccounts),
      txOptions
    );
  }

  /**
   * Migrate a v1 position to v2 layout. Adds shares_per_bin,
   * distribution_weights, and center_bin_id fields.
   *
   * @param pool - Pool public key
   * @param positionLowerBinId - Lower bin ID of the position PDA
   * @param binArrayIndex - BinArray index covering the position's bins
   * @returns Transaction signature
   */
  async migratePositionV2(
    pool: PublicKey,
    positionLowerBinId: number,
    binArrayIndex: number,
    txOptions?: TxOptions
  ): Promise<string> {
    const [position] = getPositionAddress(
      pool,
      this.provider.wallet.publicKey,
      positionLowerBinId,
      this.programId
    );
    const [binArray] = getBinArrayAddress(pool, binArrayIndex, this.programId);

    return this.sendTx(
      this.program.methods
        .migratePositionV2()
        .accounts({
          pool,
          position,
          binArray,
          owner: this.provider.wallet.publicKey,
          systemProgram: SystemProgram.programId,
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
    crankRewardY: BN = new BN(0),
    txOptions?: TxOptions
  ): Promise<string> {
    return this.sendTx(
      this.program.methods
        .configureShift(shiftEnabled, shiftDefaultMode, maxShiftBins, shiftCooldownSlots, crankRewardY)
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
    const raw = await (this.program.account as any).position.fetch(address);
    return deserializePosition(raw);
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
    const accounts = await (this.program.account as any).position.all([
      {
        memcmp: {
          offset: 8, // After discriminator: owner field
          bytes: owner.toBase58(),
        },
      },
      {
        memcmp: {
          offset: 8 + 32, // After discriminator + owner: pool field
          bytes: pool.toBase58(),
        },
      },
    ]);

    return accounts.map((a: any) => ({
      address: a.publicKey,
      account: deserializePosition(a.account),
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
    const accounts = await (this.program.account as any).position.all([
      {
        memcmp: {
          offset: 8 + 32, // After discriminator + owner: pool field
          bytes: pool.toBase58(),
        },
      },
    ]);

    return accounts.map((a: any) => ({
      address: a.publicKey,
      account: deserializePosition(a.account),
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
    const accounts = await (this.program.account as any).position.all([
      {
        memcmp: {
          offset: 8, // After discriminator: owner field
          bytes: owner.toBase58(),
        },
      },
    ]);
    return accounts.map((a: any) => ({
      address: a.publicKey,
      account: deserializePosition(a.account),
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
function deserializePosition(raw: any): Position {
  return {
    owner: raw.owner as PublicKey,
    pool: raw.pool as PublicKey,
    lowerBinId: raw.lowerBinId as number,
    upperBinId: raw.upperBinId as number,
    liquidityShares: raw.liquidityShares as BN[],
    feeCheckpointX: raw.feeCheckpointX as BN[],
    feeCheckpointY: raw.feeCheckpointY as BN[],
    feesOwedX: raw.feesOwedX as BN,
    feesOwedY: raw.feesOwedY as BN,
    bump: raw.bump as number,
    shiftMode: raw.shiftMode as number,
  };
}
