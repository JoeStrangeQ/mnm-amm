# MnM Crank Shift Keeper

Permissionless keeper bot that monitors MnM DLMM pools and cranks shift-eligible positions to follow price.

## Usage

```bash
# Install
cd crank && npm install

# Run (dry-run first)
npx tsx keeper.ts <pool-address> --dry-run

# Run for real
npx tsx keeper.ts <pool-address> --interval 2000

# Example with SOL-USDC pool
npx tsx keeper.ts 6RpxdmSgw3Shm8hsRfvZXQNBhTiyJ6YKssN36A5w4xdk
```

## How it works

1. Polls pool state every `--interval` ms (default 2s)
2. Finds all v2 positions with `shift_mode != 0` and `drift != 0`
3. Sorts by |drift| descending (prioritizes largest drift)
4. Batches up to 6 crank_shift instructions per transaction
5. Sends via Jito bundle for MEV protection

## Requirements

- Deploy authority keypair at `~/.config/solana/mnm-mainnet/deploy-authority.json`
- SOL balance for transaction fees (~0.00001 SOL per tx + 2500 lamports Jito tip)

## Railway Deployment

Set environment variables:
- `POOL_ADDRESS`: Pool public key
- `INTERVAL_MS`: Poll interval (default 2000)
- `WALLET_PATH`: Path to keypair (or mount as secret)

Start command: `npx tsx keeper.ts $POOL_ADDRESS --interval $INTERVAL_MS`
