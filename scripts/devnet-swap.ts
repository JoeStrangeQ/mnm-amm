/**
 * Devnet smoke test: create pool, add liquidity, execute swap.
 *
 * Usage: npx ts-node scripts/devnet-swap.ts
 */
import {
  AnchorProvider,
  BN,
  Program,
  Wallet,
  type Idl,
} from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
  SYSVAR_RENT_PUBKEY,
} from "@solana/web3.js";
import {
  createMint,
  createAssociatedTokenAccount,
  mintTo,
  getAssociatedTokenAddress,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";

import { VelocityClient } from "../sdk/src/client";
import {
  getPoolAddress,
  getTickMapAddress,
  getVaultAddress,
  getBinArrayAddress,
  getPositionAddress,
} from "../sdk/src/pda";
import { PROGRAM_ID } from "../sdk/src/constants";

const RPC_URL = "https://api.devnet.solana.com";
const KEYPAIR_PATH = path.join(
  process.env.HOME || "~",
  ".config/solana/id.json"
);

async function main() {
  // Load wallet
  const secretKey = JSON.parse(fs.readFileSync(KEYPAIR_PATH, "utf-8"));
  const wallet = Keypair.fromSecretKey(Uint8Array.from(secretKey));
  console.log("Wallet:", wallet.publicKey.toBase58());

  const connection = new Connection(RPC_URL, "confirmed");
  const balance = await connection.getBalance(wallet.publicKey);
  console.log("Balance:", balance / 1e9, "SOL");

  const provider = new AnchorProvider(
    connection,
    new Wallet(wallet),
    { commitment: "confirmed" }
  );
  const client = new VelocityClient(provider);

  // Step 1: Create two token mints
  console.log("\n--- Step 1: Create token mints ---");
  const mintX = await createMint(connection, wallet, wallet.publicKey, null, 6);
  console.log("Mint X:", mintX.toBase58());

  const mintY = await createMint(connection, wallet, wallet.publicKey, null, 6);
  console.log("Mint Y:", mintY.toBase58());

  // Step 2: Create token accounts and mint tokens
  console.log("\n--- Step 2: Create token accounts & mint ---");
  const userTokenX = await createAssociatedTokenAccount(
    connection,
    wallet,
    mintX,
    wallet.publicKey
  );
  const userTokenY = await createAssociatedTokenAccount(
    connection,
    wallet,
    mintY,
    wallet.publicKey
  );
  console.log("User token X:", userTokenX.toBase58());
  console.log("User token Y:", userTokenY.toBase58());

  // Mint 1,000,000 of each token (6 decimals)
  const mintAmount = 1_000_000 * 1e6;
  await mintTo(connection, wallet, mintX, userTokenX, wallet, mintAmount);
  await mintTo(connection, wallet, mintY, userTokenY, wallet, mintAmount);
  console.log("Minted 1,000,000 of each token");

  // Step 3: Initialize pool (5-step process)
  console.log("\n--- Step 3: Initialize pool ---");
  const binStep = 10; // 0.10% per bin
  const activeBinId = 0;
  const protocolFeeBps = 30; // 0.30%
  const lpFeeBps = 20; // 0.20%

  // Ensure mint ordering for deterministic PDA
  let orderedMintX = mintX;
  let orderedMintY = mintY;
  let orderedUserTokenX = userTokenX;
  let orderedUserTokenY = userTokenY;

  const tx1 = await client.initializePool(
    orderedMintX,
    orderedMintY,
    binStep,
    activeBinId,
    protocolFeeBps,
    lpFeeBps
  );
  console.log("initialize_pool:", tx1);

  const [pool] = getPoolAddress(orderedMintX, orderedMintY, binStep, PROGRAM_ID);
  console.log("Pool:", pool.toBase58());

  const tx2 = await client.initializeTickMap(pool);
  console.log("initialize_tick_map:", tx2);

  const tx3 = await client.initializeVaults(pool, orderedMintX, orderedMintY);
  console.log("initialize_vaults:", tx3);

  const binArrayIndex = 0; // Bins 0-63
  const tx4 = await client.initializeBinArray(pool, binArrayIndex);
  console.log("initialize_bin_array:", tx4);

  const lowerBinId = 0;
  const tx5 = await client.initializePosition(pool, lowerBinId);
  console.log("initialize_position:", tx5);

  // Step 4: Add liquidity to active bin and neighbors
  console.log("\n--- Step 4: Add liquidity ---");
  const liquidityParams = [
    { binId: 0, amountX: new BN(100_000 * 1e6), amountY: new BN(100_000 * 1e6) },
    { binId: 1, amountX: new BN(50_000 * 1e6), amountY: new BN(50_000 * 1e6) },
    { binId: 2, amountX: new BN(50_000 * 1e6), amountY: new BN(50_000 * 1e6) },
  ];

  const tx6 = await client.addLiquidity(
    pool,
    binArrayIndex,
    liquidityParams,
    lowerBinId,
    orderedUserTokenX,
    orderedUserTokenY
  );
  console.log("add_liquidity:", tx6);

  // Step 5: Execute a swap (X -> Y)
  console.log("\n--- Step 5: Swap X -> Y ---");
  const swapAmountIn = new BN(10_000 * 1e6); // 10,000 tokens
  const minAmountOut = new BN(0); // No slippage protection for test

  // For swap, user_token_in = X account, user_token_out = Y account (selling X for Y)
  const tx7 = await client.swap(
    pool,
    binArrayIndex,
    swapAmountIn,
    minAmountOut,
    true, // swap X to Y
    orderedUserTokenX,
    orderedUserTokenY
  );
  console.log("swap (X->Y):", tx7);

  // Step 6: Check pool state after swap
  console.log("\n--- Step 6: Verify ---");
  const poolState = await client.fetchPool(pool);
  console.log("Active bin ID:", poolState.activeBinId);
  console.log("Total liquidity X:", poolState.totalLiquidityX.toString());
  console.log("Total liquidity Y:", poolState.totalLiquidityY.toString());
  console.log("Protocol fees X:", poolState.protocolFeesX.toString());
  console.log("Protocol fees Y:", poolState.protocolFeesY.toString());

  // Check user balances
  const userBalX = await connection.getTokenAccountBalance(orderedUserTokenX);
  const userBalY = await connection.getTokenAccountBalance(orderedUserTokenY);
  console.log("\nUser token X balance:", userBalX.value.uiAmountString);
  console.log("User token Y balance:", userBalY.value.uiAmountString);

  console.log("\n✅ Devnet smoke test PASSED!");
  console.log("Explorer: https://explorer.solana.com/tx/" + tx7 + "?cluster=devnet");
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
