# MnM AMM — Mainnet Command Center

Local testing infrastructure for the MnM AMM on Solana mainnet.

## Setup

```bash
cp mainnet/.env.example mainnet/.env
# Edit .env with your RPC URL and wallet path
```

## Structure

```
mainnet/
├── .env.example          # Required environment variables
├── .env                  # Your local config (gitignored)
├── README.md             # This file
├── DEPLOY.md             # Deployment guide
├── SECURITY.md           # Security checklist (pre-deploy)
├── VULNERABILITIES.md    # Comprehensive vulnerability audit
├── AGGREGATOR.md         # Aggregator integration roadmap
├── run-all-tests.sh      # Master test runner
├── cmd/                  # CLI test scripts
│   ├── common.ts         # Shared utilities (wallet, RPC, CLI args)
│   ├── health-check.ts   # System health verification
│   ├── query-pools.ts    # List all pools (read-only)
│   ├── query-positions.ts # List positions for a wallet
│   ├── test-swap.ts      # Execute a swap
│   ├── test-pool-create.ts # Create a new pool
│   ├── test-add-liquidity.ts # Add liquidity
│   ├── test-remove-liquidity.ts # Remove liquidity
│   ├── test-claim-fees.ts # Claim fees
│   └── aggregator/       # Aggregator integration tests
│       ├── test-quote-api.ts     # Test amm-api /quote
│       ├── test-jupiter-format.ts # Jupiter V6 format check
│       └── compare-quotes.ts     # Quote vs on-chain comparison
```

## Usage

### Quick Health Check
```bash
npx ts-node mainnet/cmd/health-check.ts
```

### Read-Only Queries
```bash
npx ts-node mainnet/cmd/query-pools.ts
npx ts-node mainnet/cmd/query-positions.ts
npx ts-node mainnet/cmd/query-positions.ts --owner <pubkey>
```

### Write Operations (⚠️ sends real transactions!)
```bash
# Dry run first
npx ts-node mainnet/cmd/test-swap.ts --pool <addr> --amount 1000 --dry-run

# Live swap
npx ts-node mainnet/cmd/test-swap.ts --pool <addr> --amount 1000 --x-to-y
```

### Run All Tests
```bash
./mainnet/run-all-tests.sh              # Read-only tests
./mainnet/run-all-tests.sh --dry-run    # Simulate writes
./mainnet/run-all-tests.sh --full       # Include live swap tests
```

### Common Options
All scripts accept:
- `--dry-run` — Simulate without sending
- `--wallet <path>` — Keypair path (default: `~/.config/solana/id.json`)
- `--rpc <url>` — RPC endpoint (default: from .env)

## Dependencies

Scripts use the SDK from `sdk/src/` directly via ts-node. Requires:
- Node.js 18+
- `@coral-xyz/anchor` (from root package.json)
- `@solana/spl-token` (from root package.json)
- `dotenv` — install with `npm i -D dotenv`
