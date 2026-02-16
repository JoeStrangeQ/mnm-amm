# MnM AMM — Mainnet Deploy Runbook

> Single source of truth for mainnet deployment. Follow in order.

## Identity

| Key | Value |
|-----|-------|
| **Program ID** | `MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5` |
| **Deploy Authority** | `5NQ9HN6VeWTsrwa3EcXQAoX2ZjWgJ9RfRrjT15La5K36` |
| **Deploy Keypair** | `~/.config/solana/mnm-mainnet/deploy-authority.json` |
| **Program Keypair** | `~/.config/solana/mnm-mainnet/program-keypair.json` |
| **Estimated Cost** | ~3.73 SOL rent + fees ≈ 4 SOL |
| **Frontend** | https://velocity-amm.vercel.app |
| **Aggregator API** | `cargo run -p mnm-amm-api` (port 3080) |

## Pre-Deploy Checklist

### 1. Code Readiness
- [ ] `anchor build` clean (zero warnings)
- [ ] `cargo test -p mnm-amm` — 30/30 pass
- [ ] `cargo test -p mnm-amm-core` — 13/13 pass
- [ ] `cargo test -p mnm-amm-cpi` — 2/2 pass
- [ ] All program IDs point to `MnMRzP...` (mainnet) in:
  - [x] `Anchor.toml` [programs.mainnet]
  - [x] `app/.env.local` / `.env.production`
  - [x] `app/sdk/idl.ts`
  - [x] `sdk/src/idl.ts`
  - [x] `sdk/src/constants.ts` (PROGRAM_ID)
  - [x] `crates/amm-cpi/src/lib.rs`
  - [x] `app/src/lib/constants.ts`
- [ ] No devnet RPC URLs in production paths
  - [x] `crates/amm-api/src/main.rs` defaults to mainnet
  - [x] `app/.env.production` uses Triton mainnet RPC

### 2. Security
- [ ] M-01: Output token ownership constraints verified ✅
- [ ] L-02: Shift cooldown bypass fixed ✅
- [ ] `cargo audit` — no critical vulns (2 low/info accepted)
- [ ] `npm audit` — 33 transitive from WalletConnect (accepted)
- [ ] No hardcoded secrets in source
- [ ] Deploy authority key NOT in repo (only `~/.config/solana/mnm-mainnet/`)
- [ ] 1Password backup confirmed for both keypairs

### 3. Funding
- [ ] Joe sends ~4 SOL to `5NQ9HN6VeWTsrwa3EcXQAoX2ZjWgJ9RfRrjT15La5K36`
- [ ] Verify balance: `solana balance 5NQ9HN6VeWTsrwa3EcXQAoX2ZjWgJ9RfRrjT15La5K36 -u mainnet-beta`

## Deploy Commands

```bash
# 1. Set Solana CLI to mainnet
solana config set --url https://api.mainnet-beta.solana.com
solana config set --keypair ~/.config/solana/mnm-mainnet/deploy-authority.json

# 2. Verify identity
solana address  # Should print: 5NQ9HN6VeWTsrwa3EcXQAoX2ZjWgJ9RfRrjT15La5K36
solana balance  # Should show ≥ 4 SOL

# 3. Build for mainnet (uses program keypair for deterministic address)
anchor build -- --features mainnet  # if feature-gated, otherwise:
anchor build

# 4. Verify the built .so matches expected program ID
solana-keygen pubkey ~/.config/solana/mnm-mainnet/program-keypair.json
# Must print: MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5

# 5. Deploy
solana program deploy \
  target/deploy/mnm_amm.so \
  --program-id ~/.config/solana/mnm-mainnet/program-keypair.json \
  --keypair ~/.config/solana/mnm-mainnet/deploy-authority.json \
  --url mainnet-beta \
  --max-sign-attempts 5

# 6. Verify deployment
solana program show MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5 -u mainnet-beta
```

## Post-Deploy Checklist

- [ ] Program shows on Solscan/Explorer
- [ ] `Authority` field shows `5NQ9HN6VeWTsrwa3EcXQAoX2ZjWgJ9RfRrjT15La5K36`
- [ ] Frontend connects to mainnet program (create test pool)
- [ ] Aggregator API can fetch pool data from mainnet
- [ ] Seed first pool (SOL-USDC recommended)

## Upgrade Flow

```bash
# Build new version
anchor build

# Deploy upgrade (same authority)
solana program deploy \
  target/deploy/mnm_amm.so \
  --program-id MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5 \
  --keypair ~/.config/solana/mnm-mainnet/deploy-authority.json \
  --url mainnet-beta

# Later: transfer authority to Squads multisig
solana program set-upgrade-authority \
  MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5 \
  --new-upgrade-authority <SQUADS_VAULT_ADDRESS> \
  --keypair ~/.config/solana/mnm-mainnet/deploy-authority.json \
  --url mainnet-beta
```

## Emergency: Freeze Program

```bash
# If critical exploit found, disable upgrades (irreversible!)
# DO NOT do this unless absolutely necessary
solana program set-upgrade-authority \
  MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5 \
  --final \
  --keypair ~/.config/solana/mnm-mainnet/deploy-authority.json \
  --url mainnet-beta
```
