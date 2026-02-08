import { startAnchor, ProgramTestContext } from "solana-bankrun";
import { PublicKey, Keypair } from "@solana/web3.js";
import { expect } from "chai";

import {
  POOL_SIZE,
  getPoolAddress,
  getTickMapAddress,
  getVaultXAddress,
  getVaultYAddress,
  createMint,
  sendTx,
  sendTxExpectFail,
  buildInitializePoolIx,
  buildInitializeTickMapIx,
  buildInitializeVaultsIx,
  decodePoolState,
  decodeTickMap,
  TOKEN_PROGRAM_ID,
} from "./helpers";

describe("Velocity AMM - Initialize", () => {
  let context: ProgramTestContext;
  let payer: Keypair;

  beforeEach(async () => {
    context = await startAnchor(".", [], []);
    payer = context.payer;
  });

  describe("initialize_pool", () => {
    it("initializes pool with valid parameters", async () => {
      const mintX = await createMint(context, payer, payer.publicKey);
      const mintY = await createMint(context, payer, payer.publicKey);

      const binStep = 10;
      const activeBinId = 0;
      const protocolFeeBps = 10;
      const lpFeeBps = 30;

      const [pool] = getPoolAddress(
        mintX.publicKey,
        mintY.publicKey,
        binStep
      );

      const ix = buildInitializePoolIx(
        pool,
        mintX.publicKey,
        mintY.publicKey,
        payer.publicKey,
        binStep,
        activeBinId,
        protocolFeeBps,
        lpFeeBps
      );

      await sendTx(context, [ix], [payer]);

      // Verify pool state
      const poolAcct = await context.banksClient.getAccount(pool);
      expect(poolAcct).to.not.be.null;
      expect(poolAcct!.data.length).to.equal(POOL_SIZE);

      const poolState = decodePoolState(Buffer.from(poolAcct!.data));
      expect(poolState.authority.toBase58()).to.equal(
        payer.publicKey.toBase58()
      );
      expect(poolState.tokenMintX.toBase58()).to.equal(
        mintX.publicKey.toBase58()
      );
      expect(poolState.tokenMintY.toBase58()).to.equal(
        mintY.publicKey.toBase58()
      );
      expect(poolState.activeBinId).to.equal(activeBinId);
      expect(poolState.binStep).to.equal(binStep);
      expect(poolState.protocolFeeBps).to.equal(protocolFeeBps);
      expect(poolState.lpFeeBps).to.equal(lpFeeBps);
      expect(poolState.isPaused).to.equal(0);
      expect(poolState.totalLiquidityX.toNumber()).to.equal(0);
      expect(poolState.totalLiquidityY.toNumber()).to.equal(0);
    });

    it("initializes pool with non-zero active_bin_id", async () => {
      const mintX = await createMint(context, payer, payer.publicKey);
      const mintY = await createMint(context, payer, payer.publicKey);

      const binStep = 25;
      const activeBinId = 100;

      const [pool] = getPoolAddress(
        mintX.publicKey,
        mintY.publicKey,
        binStep
      );

      const ix = buildInitializePoolIx(
        pool,
        mintX.publicKey,
        mintY.publicKey,
        payer.publicKey,
        binStep,
        activeBinId,
        5,
        20
      );

      await sendTx(context, [ix], [payer]);

      const poolAcct = await context.banksClient.getAccount(pool);
      const poolState = decodePoolState(Buffer.from(poolAcct!.data));
      expect(poolState.activeBinId).to.equal(activeBinId);
      expect(poolState.binStep).to.equal(binStep);
    });

    it("rejects invalid bin step (0)", async () => {
      const mintX = await createMint(context, payer, payer.publicKey);
      const mintY = await createMint(context, payer, payer.publicKey);

      const binStep = 0;
      const [pool] = getPoolAddress(
        mintX.publicKey,
        mintY.publicKey,
        binStep
      );

      const ix = buildInitializePoolIx(
        pool,
        mintX.publicKey,
        mintY.publicKey,
        payer.publicKey,
        binStep,
        0,
        10,
        30
      );

      const result = await sendTxExpectFail(context, [ix], [payer]);
      expect(result).to.not.be.null;
    });

    it("rejects invalid bin step (501)", async () => {
      const mintX = await createMint(context, payer, payer.publicKey);
      const mintY = await createMint(context, payer, payer.publicKey);

      const binStep = 501;
      const [pool] = getPoolAddress(
        mintX.publicKey,
        mintY.publicKey,
        binStep
      );

      const ix = buildInitializePoolIx(
        pool,
        mintX.publicKey,
        mintY.publicKey,
        payer.publicKey,
        binStep,
        0,
        10,
        30
      );

      const result = await sendTxExpectFail(context, [ix], [payer]);
      expect(result).to.not.be.null;
    });

    it("rejects excessive protocol fee (1000 bps)", async () => {
      const mintX = await createMint(context, payer, payer.publicKey);
      const mintY = await createMint(context, payer, payer.publicKey);

      const [pool] = getPoolAddress(mintX.publicKey, mintY.publicKey, 10);

      const ix = buildInitializePoolIx(
        pool,
        mintX.publicKey,
        mintY.publicKey,
        payer.publicKey,
        10,
        0,
        1000, // exactly 1000 should fail (< 1000 required)
        30
      );

      const result = await sendTxExpectFail(context, [ix], [payer]);
      expect(result).to.not.be.null;
    });

    it("rejects excessive lp fee (1000 bps)", async () => {
      const mintX = await createMint(context, payer, payer.publicKey);
      const mintY = await createMint(context, payer, payer.publicKey);

      const [pool] = getPoolAddress(mintX.publicKey, mintY.publicKey, 10);

      const ix = buildInitializePoolIx(
        pool,
        mintX.publicKey,
        mintY.publicKey,
        payer.publicKey,
        10,
        0,
        10,
        1000 // exactly 1000 should fail
      );

      const result = await sendTxExpectFail(context, [ix], [payer]);
      expect(result).to.not.be.null;
    });

    it("allows maximum valid bin step (500)", async () => {
      const mintX = await createMint(context, payer, payer.publicKey);
      const mintY = await createMint(context, payer, payer.publicKey);

      const [pool] = getPoolAddress(mintX.publicKey, mintY.publicKey, 500);

      const ix = buildInitializePoolIx(
        pool,
        mintX.publicKey,
        mintY.publicKey,
        payer.publicKey,
        500,
        0,
        10,
        30
      );

      await sendTx(context, [ix], [payer]);

      const poolAcct = await context.banksClient.getAccount(pool);
      const poolState = decodePoolState(Buffer.from(poolAcct!.data));
      expect(poolState.binStep).to.equal(500);
    });
  });

  describe("initialize_tick_map", () => {
    it("initializes tick map for pool", async () => {
      const mintX = await createMint(context, payer, payer.publicKey);
      const mintY = await createMint(context, payer, payer.publicKey);

      const [pool] = getPoolAddress(mintX.publicKey, mintY.publicKey, 10);
      const [tickMap] = getTickMapAddress(pool);

      // First initialize pool
      const initPoolIx = buildInitializePoolIx(
        pool,
        mintX.publicKey,
        mintY.publicKey,
        payer.publicKey,
        10,
        0,
        10,
        30
      );
      await sendTx(context, [initPoolIx], [payer]);

      // Then initialize tick map
      const initTickMapIx = buildInitializeTickMapIx(
        pool,
        tickMap,
        payer.publicKey
      );
      await sendTx(context, [initTickMapIx], [payer]);

      // Verify tick map
      const tmAcct = await context.banksClient.getAccount(tickMap);
      expect(tmAcct).to.not.be.null;

      const tmState = decodeTickMap(Buffer.from(tmAcct!.data));
      expect(tmState.pool.toBase58()).to.equal(pool.toBase58());

      // Bitmap should be all zeros
      for (let i = 0; i < 14; i++) {
        expect(tmState.bitmap[i].toNumber()).to.equal(0);
      }
    });
  });

  describe("initialize_vaults", () => {
    it("initializes token vaults for pool", async () => {
      const mintX = await createMint(context, payer, payer.publicKey);
      const mintY = await createMint(context, payer, payer.publicKey);

      const [pool] = getPoolAddress(mintX.publicKey, mintY.publicKey, 10);
      const [tickMap] = getTickMapAddress(pool);
      const [vaultX] = getVaultXAddress(pool);
      const [vaultY] = getVaultYAddress(pool);

      // Initialize pool
      const initPoolIx = buildInitializePoolIx(
        pool,
        mintX.publicKey,
        mintY.publicKey,
        payer.publicKey,
        10,
        0,
        10,
        30
      );
      await sendTx(context, [initPoolIx], [payer]);

      // Initialize vaults
      const initVaultsIx = buildInitializeVaultsIx(
        pool,
        mintX.publicKey,
        mintY.publicKey,
        vaultX,
        vaultY,
        payer.publicKey
      );
      await sendTx(context, [initVaultsIx], [payer]);

      // Verify pool state has vaults set
      const poolAcct = await context.banksClient.getAccount(pool);
      const poolState = decodePoolState(Buffer.from(poolAcct!.data));
      expect(poolState.tokenVaultX.toBase58()).to.equal(vaultX.toBase58());
      expect(poolState.tokenVaultY.toBase58()).to.equal(vaultY.toBase58());

      // Verify vault accounts exist and are token accounts
      const vaultXAcct = await context.banksClient.getAccount(vaultX);
      expect(vaultXAcct).to.not.be.null;
      expect(vaultXAcct!.owner.toBase58()).to.equal(
        TOKEN_PROGRAM_ID.toBase58()
      );

      const vaultYAcct = await context.banksClient.getAccount(vaultY);
      expect(vaultYAcct).to.not.be.null;
      expect(vaultYAcct!.owner.toBase58()).to.equal(
        TOKEN_PROGRAM_ID.toBase58()
      );

      // Verify vault mints match pool mints
      // SPL token account layout: mint is first 32 bytes
      const vaultXMint = new PublicKey(
        Buffer.from(vaultXAcct!.data).subarray(0, 32)
      );
      const vaultYMint = new PublicKey(
        Buffer.from(vaultYAcct!.data).subarray(0, 32)
      );
      expect(vaultXMint.toBase58()).to.equal(mintX.publicKey.toBase58());
      expect(vaultYMint.toBase58()).to.equal(mintY.publicKey.toBase58());

      // Verify vault authority is the pool PDA
      // SPL token account layout: owner is at offset 32
      const vaultXOwner = new PublicKey(
        Buffer.from(vaultXAcct!.data).subarray(32, 64)
      );
      expect(vaultXOwner.toBase58()).to.equal(pool.toBase58());
    });
  });
});
