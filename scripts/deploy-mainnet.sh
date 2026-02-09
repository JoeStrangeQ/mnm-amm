#!/usr/bin/env bash
#
# Deploy Velocity AMM to Solana mainnet-beta.
#
# Usage:
#   ./scripts/deploy-mainnet.sh
#
# Prerequisites:
#   - Anchor CLI installed
#   - Solana CLI configured with deploy keypair
#   - Sufficient SOL balance for deployment (~5 SOL recommended)
#
set -euo pipefail

MAINNET_RPC="https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea"
PROGRAM_SO="target/deploy/velocity_amm.so"
PROGRAM_KEYPAIR="target/deploy/velocity_amm-keypair.json"

echo "============================================"
echo "  Velocity AMM — Mainnet Deployment"
echo "============================================"
echo ""

# --- Safety check: confirm intent ---
read -rp "You are about to deploy to MAINNET. Continue? (yes/no): " confirm
if [[ "$confirm" != "yes" ]]; then
  echo "Aborted."
  exit 0
fi

# --- Check solana CLI ---
if ! command -v solana &>/dev/null; then
  echo "ERROR: solana CLI not found. Install it first."
  exit 1
fi

if ! command -v anchor &>/dev/null; then
  echo "ERROR: anchor CLI not found. Install it first."
  exit 1
fi

# --- Show wallet info ---
WALLET=$(solana address)
echo ""
echo "Deploy wallet: $WALLET"

# --- Balance check ---
BALANCE=$(solana balance --url "$MAINNET_RPC" "$WALLET" | awk '{print $1}')
echo "Wallet balance: $BALANCE SOL"

# Require at least 3 SOL
MIN_BALANCE=3
if (( $(echo "$BALANCE < $MIN_BALANCE" | bc -l) )); then
  echo "ERROR: Insufficient balance. Need at least $MIN_BALANCE SOL for deployment."
  exit 1
fi

# --- Build ---
echo ""
echo "Building program..."
anchor build
echo "Build complete."

# --- Show program keypair address ---
if [[ -f "$PROGRAM_KEYPAIR" ]]; then
  PROGRAM_ID=$(solana-keygen pubkey "$PROGRAM_KEYPAIR")
  echo ""
  echo "Program ID (from keypair): $PROGRAM_ID"
else
  echo ""
  echo "WARNING: No program keypair found at $PROGRAM_KEYPAIR"
  echo "If this is a first deploy, anchor build should have generated it."
fi

# --- Verify binary exists ---
if [[ ! -f "$PROGRAM_SO" ]]; then
  echo "ERROR: Program binary not found at $PROGRAM_SO"
  exit 1
fi

BINARY_SIZE=$(du -h "$PROGRAM_SO" | awk '{print $1}')
echo "Binary size: $BINARY_SIZE"

# --- Final confirmation ---
echo ""
echo "Ready to deploy:"
echo "  Program:  $PROGRAM_SO"
echo "  Cluster:  mainnet-beta"
echo "  RPC:      $MAINNET_RPC"
echo "  Wallet:   $WALLET"
echo "  Balance:  $BALANCE SOL"
echo ""
read -rp "Proceed with deployment? (yes/no): " confirm2
if [[ "$confirm2" != "yes" ]]; then
  echo "Aborted."
  exit 0
fi

# --- Deploy ---
echo ""
echo "Deploying..."
solana program deploy \
  "$PROGRAM_SO" \
  --url "$MAINNET_RPC" \
  --keypair ~/.config/solana/id.json \
  --program-id "$PROGRAM_KEYPAIR" \
  --with-compute-unit-price 50000

echo ""
echo "============================================"
echo "  Deployment complete!"
echo "============================================"
echo ""
echo "Program ID: $PROGRAM_ID"
echo ""
echo "Next steps:"
echo "  1. Verify the program ID matches Anchor.toml [programs.mainnet]"
echo "  2. Update .env.mainnet NEXT_PUBLIC_PROGRAM_ID=$PROGRAM_ID"
echo "  3. Set upgrade authority (if using multisig):"
echo "     solana program set-upgrade-authority $PROGRAM_ID --new-upgrade-authority <MULTISIG>"
echo "  4. Run the pool creation script:"
echo "     npx ts-node scripts/create-mainnet-pool.ts"
echo ""
