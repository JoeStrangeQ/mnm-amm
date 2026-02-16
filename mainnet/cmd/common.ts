/**
 * Shared utilities for mainnet command scripts.
 */
import {
  AnchorProvider,
  Wallet,
} from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import * as fs from "fs";
import * as path from "path";
import * as dotenv from "dotenv";

// Load .env from mainnet/ directory
dotenv.config({ path: path.join(__dirname, "..", ".env") });

// ─── Constants ──────────────────────────────────────────────────────────────

export const DEFAULT_RPC_URL = process.env.MNM_RPC_URL
  || "https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea";

export const DEFAULT_WALLET_PATH = process.env.WALLET_KEYPAIR_PATH
  || path.join(process.env.HOME || "~", ".config/solana/id.json");

export const PROGRAM_ID = new PublicKey(
  process.env.MNM_PROGRAM_ID || "MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5"
);

export const EXPLORER_BASE = "https://explorer.solana.com";

// ─── CLI Arg Parsing ────────────────────────────────────────────────────────

export interface CliArgs {
  dryRun: boolean;
  walletPath: string;
  rpcUrl: string;
  extra: Record<string, string>;
}

export function parseArgs(): CliArgs {
  const args = process.argv.slice(2);
  const result: CliArgs = {
    dryRun: false,
    walletPath: DEFAULT_WALLET_PATH,
    rpcUrl: DEFAULT_RPC_URL,
    extra: {},
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--dry-run") {
      result.dryRun = true;
    } else if (arg === "--wallet" && args[i + 1]) {
      result.walletPath = args[++i];
    } else if (arg === "--rpc" && args[i + 1]) {
      result.rpcUrl = args[++i];
    } else if (arg.startsWith("--") && args[i + 1]) {
      result.extra[arg.slice(2)] = args[++i];
    }
  }

  return result;
}

// ─── Wallet & Provider ──────────────────────────────────────────────────────

export function loadKeypair(walletPath: string): Keypair {
  const resolved = walletPath.startsWith("~")
    ? path.join(process.env.HOME || "", walletPath.slice(1))
    : walletPath;

  if (!fs.existsSync(resolved)) {
    throw new Error(`Wallet keypair not found: ${resolved}`);
  }

  const raw = JSON.parse(fs.readFileSync(resolved, "utf8"));
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

export function createProvider(rpcUrl: string, keypair: Keypair): AnchorProvider {
  const connection = new Connection(rpcUrl, "confirmed");
  const wallet = new Wallet(keypair);
  return new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
}

// ─── Output Helpers ─────────────────────────────────────────────────────────

export function explorerLink(sig: string): string {
  return `${EXPLORER_BASE}/tx/${sig}`;
}

export function explorerAccountLink(address: string): string {
  return `${EXPLORER_BASE}/address/${address}`;
}

export function success(msg: string, sig?: string) {
  console.log(`\n✅ ${msg}`);
  if (sig) {
    console.log(`   Signature: ${sig}`);
    console.log(`   Explorer:  ${explorerLink(sig)}`);
  }
}

export function fail(msg: string, err?: any) {
  console.error(`\n❌ ${msg}`);
  if (err) console.error(`   ${err}`);
  process.exit(1);
}

export function info(msg: string) {
  console.log(`ℹ️  ${msg}`);
}

export function dryRunMsg() {
  console.log("\n🏜️  DRY RUN — transaction simulated but NOT sent\n");
}

/**
 * Simulate a transaction without sending (for --dry-run).
 */
export async function simulateTx(
  provider: AnchorProvider,
  tx: Transaction
): Promise<void> {
  tx.recentBlockhash = (await provider.connection.getLatestBlockhash()).blockhash;
  tx.feePayer = provider.wallet.publicKey;
  const sim = await provider.connection.simulateTransaction(tx);
  if (sim.value.err) {
    throw new Error(`Simulation failed: ${JSON.stringify(sim.value.err)}\nLogs: ${sim.value.logs?.join("\n")}`);
  }
  console.log("   Simulation OK — logs:");
  sim.value.logs?.forEach(l => console.log(`   ${l}`));
}
