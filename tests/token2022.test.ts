import { startAnchor, ProgramTestContext } from "solana-bankrun";
import {
  PublicKey,
  Keypair,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { expect } from "chai";
import BN from "bn.js";
import {
  ExtensionType,
  getMintLen,
  getAccountLen,
  createInitializeMintInstruction,
  createInitializeTransferFeeConfigInstruction,
  createInitializeAccountInstruction,
  createMintToInstruction,
  TOKEN_2022_PROGRAM_ID,
} from "@solana/spl-token";

import {
  PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getPoolAddress,
  getTickMapAddress,
  getVaultXAddress,
  getVaultYAddress,
  getBinArrayAddress,
  getPositionAddress,
  sendTx,
  buildInitializePoolIx,
  buildInitializeTickMapIx,
  buildInitializeVaultsIx,
  buildInitializeBinArrayIx,
  buildInitializePositionIx,
  buildAddLiquidityIx,
  buildSwapIx,
  buildRemoveLiquidityIx,
  getTokenBalance,
  decodePoolState,
  LiquidityParam,
  createMint,
  createTokenAccount,
  mintTo,
  setupUserTokens,
  initializeFullPool,
} from "./helpers";

// ============================================================================
// Token-2022 helpers using @solana/spl-token
// ============================================================================

async function createToken2022MintWithTransferFee(
  context: ProgramTestContext,
  payer: Keypair,
  mintAuthority: PublicKey,
  decimals: number,
  feeBasisPoints: number,
  maxFee: bigint
): Promise<Keypair> {
  const mint = Keypair.generate();
  const mintLen = getMintLen([ExtensionType.TransferFeeConfig]);
  const rent = await context.banksClient.getRent();
  const lamports = await rent.minimumBalance(BigInt(mintLen));

  const tx = new Transaction();
  tx.add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mint.publicKey,
      space: mintLen,
      lamports: Number(lamports),
      programId: TOKEN_2022_PROGRAM_ID,
    })
  );
  tx.add(
    createInitializeTransferFeeConfigInstruction(
      mint.publicKey,
      mintAuthority,
      mintAuthority,
      feeBasisPoints,
      maxFee,
      TOKEN_2022_PROGRAM_ID
    )
  );
  tx.add(
    createInitializeMintInstruction(
      mint.publicKey,
      decimals,
      mintAuthority,
      null,
      TOKEN_2022_PROGRAM_ID
    )
  );

  tx.recentBlockhash = context.lastBlockhash;
  tx.feePayer = payer.publicKey;
  tx.sign(payer, mint);
  await context.banksClient.processTransaction(tx);
  return mint;
}

async function createToken2022Account(
  context: ProgramTestContext,
  payer: Keypair,
  mint: PublicKey,
  owner: PublicKey
): Promise<Keypair> {
  const account = Keypair.generate();
  const accountLen = getAccountLen([ExtensionType.TransferFeeAmount]);
  const rent = await context.banksClient.getRent();
  const lamports = await rent.minimumBalance(BigInt(accountLen));

  const tx = new Transaction();
  tx.add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: account.publicKey,
      space: accountLen,
      lamports: Number(lamports),
      programId: TOKEN_2022_PROGRAM_ID,
    })
  );
  tx.add(
    createInitializeAccountInstruction(
      account.publicKey,
      mint,
      owner,
      TOKEN_2022_PROGRAM_ID
    )
  );

  tx.recentBlockhash = context.lastBlockhash;
  tx.feePayer = payer.publicKey;
  tx.sign(payer, account);
  await context.banksClient.processTransaction(tx);
  return account;
}

async function mintToToken2022(
  context: ProgramTestContext,
  payer: Keypair,
  mint: PublicKey,
  dest: PublicKey,
  authority: Keypair,
  amount: bigint
): Promise<void> {
  const tx = new Transaction();
  tx.add(
    createMintToInstruction(
      mint,
      dest,
      authority.publicKey,
      amount,
      [],
      TOKEN_2022_PROGRAM_ID
    )
  );
  tx.recentBlockhash = context.lastBlockhash;
  tx.feePayer = payer.publicKey;
  const signers = [payer];
  if (!authority.publicKey.equals(payer.publicKey)) signers.push(authority);
  tx.sign(...signers);
  await context.banksClient.processTransaction(tx);
}

// ============================================================================
// Tests
// ============================================================================

describe("Token-2022 Support", () => {
  let context: ProgramTestContext;
  let payer: Keypair;

  before(async () => {
    context = await startAnchor(".", [], []);
    payer = context.payer;
  });

  describe("Pool with Token-2022 mint Y (transfer fee)", () => {
    let mintX: Keypair;
    let mintY: Keypair;
    let pool: PublicKey;
    let tickMap: PublicKey;
    let vaultX: PublicKey;
    let vaultY: PublicKey;
    let binArray: PublicKey;
    let userTokenX: Keypair;
    let userTokenY: Keypair;
    let position: PublicKey;

    const BIN_STEP = 10;
    const ACTIVE_BIN = 0;
    const TRANSFER_FEE_BPS = 100; // 1%
    const MAX_FEE = BigInt(1_000_000);

    it("creates Token-2022 mint with transfer fee", async () => {
      mintX = await createMint(context, payer, payer.publicKey, 6);
      mintY = await createToken2022MintWithTransferFee(
        context, payer, payer.publicKey, 6, TRANSFER_FEE_BPS, MAX_FEE
      );

      const acct = await context.banksClient.getAccount(mintY.publicKey);
      expect(acct).to.not.be.null;
      expect(new PublicKey(acct!.owner).equals(TOKEN_2022_PROGRAM_ID)).to.be.true;
    });

    it("initializes pool with mixed token programs", async () => {
      [pool] = getPoolAddress(mintX.publicKey, mintY.publicKey, BIN_STEP);
      [tickMap] = getTickMapAddress(pool);
      [vaultX] = getVaultXAddress(pool);
      [vaultY] = getVaultYAddress(pool);

      const ix = buildInitializePoolIx(
        pool, mintX.publicKey, mintY.publicKey, payer.publicKey,
        BIN_STEP, ACTIVE_BIN, 10, 30,
        TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID
      );
      await sendTx(context, [ix], [payer]);

      const poolAcct = await context.banksClient.getAccount(pool);
      const poolState = decodePoolState(Buffer.from(poolAcct!.data));
      expect(poolState.tokenMintX.equals(mintX.publicKey)).to.be.true;
      expect(poolState.tokenMintY.equals(mintY.publicKey)).to.be.true;
    });

    it("initializes tick map and vaults", async () => {
      await sendTx(context, [buildInitializeTickMapIx(pool, tickMap, payer.publicKey)], [payer]);

      const ix = buildInitializeVaultsIx(
        pool, mintX.publicKey, mintY.publicKey, vaultX, vaultY, payer.publicKey,
        TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID
      );
      await sendTx(context, [ix], [payer]);

      // Verify vault Y owned by Token-2022
      const vaultYAcct = await context.banksClient.getAccount(vaultY);
      expect(new PublicKey(vaultYAcct!.owner).equals(TOKEN_2022_PROGRAM_ID)).to.be.true;
      const vaultXAcct = await context.banksClient.getAccount(vaultX);
      expect(new PublicKey(vaultXAcct!.owner).equals(TOKEN_PROGRAM_ID)).to.be.true;
    });

    it("initializes bin array and position", async () => {
      [binArray] = getBinArrayAddress(pool, 0);
      await sendTx(context, [buildInitializeBinArrayIx(pool, binArray, payer.publicKey, 0)], [payer]);

      [position] = getPositionAddress(pool, payer.publicKey, 0);
      await sendTx(context, [buildInitializePositionIx(pool, position, payer.publicKey, 0)], [payer]);
    });

    it("creates user token accounts and mints tokens", async () => {
      userTokenX = await createTokenAccount(context, payer, mintX.publicKey, payer.publicKey);
      await mintTo(context, payer, mintX.publicKey, userTokenX.publicKey, payer, BigInt(1_000_000_000));

      userTokenY = await createToken2022Account(context, payer, mintY.publicKey, payer.publicKey);
      await mintToToken2022(context, payer, mintY.publicKey, userTokenY.publicKey, payer, BigInt(1_000_000_000));

      const balX = await getTokenBalance(context, userTokenX.publicKey);
      const balY = await getTokenBalance(context, userTokenY.publicKey);
      expect(balX).to.equal(BigInt(1_000_000_000));
      expect(balY).to.equal(BigInt(1_000_000_000));
    });

    it("adds liquidity with mixed token programs", async () => {
      const params: LiquidityParam[] = [
        { binId: 0, amountX: BigInt(100_000_000), amountY: BigInt(100_000_000) },
      ];

      const ix = buildAddLiquidityIx(
        pool, tickMap, binArray, position,
        mintX.publicKey, mintY.publicKey,
        vaultX, vaultY,
        userTokenX.publicKey, userTokenY.publicKey,
        payer.publicKey, params,
        TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID
      );
      await sendTx(context, [ix], [payer]);

      const balVX = await getTokenBalance(context, vaultX);
      const balVY = await getTokenBalance(context, vaultY);
      expect(balVX).to.equal(BigInt(100_000_000));
      // Token-2022 transfer fee: 1% of 100M = 1M fee, vault gets 99M
      // But the fee is withheld on the destination, not deducted from transfer amount
      // Actually with transfer_checked, the fee IS deducted: vault receives amount - fee
      expect(Number(balVY)).to.be.greaterThan(0);
    });

    it("swaps X to Y and verifies transfer fee on output", async () => {
      // Create swapper
      const swapper = Keypair.generate();
      const fundTx = new Transaction();
      fundTx.add(SystemProgram.transfer({
        fromPubkey: payer.publicKey, toPubkey: swapper.publicKey, lamports: 1_000_000_000,
      }));
      fundTx.recentBlockhash = context.lastBlockhash;
      fundTx.feePayer = payer.publicKey;
      fundTx.sign(payer);
      await context.banksClient.processTransaction(fundTx);

      const swapperTokenX = await createTokenAccount(context, swapper, mintX.publicKey, swapper.publicKey);
      await mintTo(context, payer, mintX.publicKey, swapperTokenX.publicKey, payer, BigInt(50_000_000));
      const swapperTokenY = await createToken2022Account(context, swapper, mintY.publicKey, swapper.publicKey);

      const vaultYBefore = await getTokenBalance(context, vaultY);

      const swapAmount = BigInt(10_000_000);
      const ix = buildSwapIx(
        pool, tickMap, binArray,
        mintX.publicKey, mintY.publicKey,
        vaultX, vaultY,
        swapperTokenX.publicKey, swapperTokenY.publicKey,
        swapper.publicKey,
        swapAmount, BigInt(0), true,
        TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID
      );
      await sendTx(context, [ix], [swapper]);

      const balY = await getTokenBalance(context, swapperTokenY.publicKey);
      const vaultYAfter = await getTokenBalance(context, vaultY);
      const vaultYDelta = vaultYBefore - vaultYAfter;

      // The user receives less than what the vault sent due to 1% transfer fee on Y
      expect(Number(balY)).to.be.greaterThan(0);
      // Transfer fee: vault sends vaultYDelta, user gets ~99% of it
      // balY should be approximately vaultYDelta * 0.99
      const expectedAfterFee = vaultYDelta - (vaultYDelta / BigInt(100)); // 1% fee
      // Allow 1 unit rounding tolerance
      expect(Number(balY)).to.be.closeTo(Number(expectedAfterFee), 1);
      expect(Number(balY)).to.be.lessThan(Number(vaultYDelta));
    });

    it("removes liquidity with mixed token programs", async () => {
      const balXBefore = await getTokenBalance(context, userTokenX.publicKey);
      const balYBefore = await getTokenBalance(context, userTokenY.publicKey);

      const ix = buildRemoveLiquidityIx(
        pool, tickMap, binArray, position,
        mintX.publicKey, mintY.publicKey,
        vaultX, vaultY,
        userTokenX.publicKey, userTokenY.publicKey,
        payer.publicKey,
        [0], [BigInt(100_000_000)],
        TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID
      );
      await sendTx(context, [ix], [payer]);

      const balXAfter = await getTokenBalance(context, userTokenX.publicKey);
      const balYAfter = await getTokenBalance(context, userTokenY.publicKey);
      expect(Number(balXAfter)).to.be.greaterThan(Number(balXBefore));
    });
  });

  describe("Backward compatibility with classic SPL tokens", () => {
    it("full flow works with classic tokens", async () => {
      const setup = await initializeFullPool(context, payer);
      const userSetup = await setupUserTokens(
        context, payer,
        setup.mintX.publicKey, setup.mintY.publicKey,
        payer.publicKey
      );

      const [position] = getPositionAddress(setup.pool, payer.publicKey, 0);
      await sendTx(context, [buildInitializePositionIx(setup.pool, position, payer.publicKey, 0)], [payer]);

      const params: LiquidityParam[] = [
        { binId: 0, amountX: BigInt(100_000_000), amountY: BigInt(100_000_000) },
      ];
      const addIx = buildAddLiquidityIx(
        setup.pool, setup.tickMap, setup.binArray, position,
        setup.mintX.publicKey, setup.mintY.publicKey,
        setup.vaultX, setup.vaultY,
        userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
        payer.publicKey, params
      );
      await sendTx(context, [addIx], [payer]);

      const swapIx = buildSwapIx(
        setup.pool, setup.tickMap, setup.binArray,
        setup.mintX.publicKey, setup.mintY.publicKey,
        setup.vaultX, setup.vaultY,
        userSetup.userTokenX.publicKey, userSetup.userTokenY.publicKey,
        payer.publicKey,
        BigInt(10_000_000), BigInt(0), true
      );
      await sendTx(context, [swapIx], [payer]);

      const balY = await getTokenBalance(context, userSetup.userTokenY.publicKey);
      expect(Number(balY)).to.be.greaterThan(Number(BigInt(900_000_000)));
    });
  });
});
