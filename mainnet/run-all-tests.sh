#!/usr/bin/env bash
# MnM AMM Mainnet Test Suite
# Runs all command-center tests in sequence.
#
# Usage:
#   ./mainnet/run-all-tests.sh              # All tests (read-only by default)
#   ./mainnet/run-all-tests.sh --dry-run    # Simulate write operations
#   ./mainnet/run-all-tests.sh --full       # Include swap/liquidity tests (⚠️ sends real txs!)
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_DIR"

DRY_RUN=""
FULL=false
for arg in "$@"; do
  case $arg in
    --dry-run) DRY_RUN="--dry-run" ;;
    --full) FULL=true ;;
  esac
done

PASS=0
FAIL=0
SKIP=0

run_test() {
  local name="$1"
  shift
  echo ""
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "  $name"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  if "$@"; then
    PASS=$((PASS + 1))
    echo "  ✅ PASS: $name"
  else
    FAIL=$((FAIL + 1))
    echo "  ❌ FAIL: $name"
  fi
}

skip_test() {
  SKIP=$((SKIP + 1))
  echo ""
  echo "  ⏭️  SKIP: $1 (use --full to include)"
}

echo "🚀 MnM AMM Mainnet Test Suite"
echo "   $(date)"
echo "   Dry run: ${DRY_RUN:-no}"
echo "   Full:    $FULL"

# ─── Read-Only Tests ─────────────────────────────────────────────────────────

run_test "Health Check" \
  npx ts-node mainnet/cmd/health-check.ts

run_test "Query Pools" \
  npx ts-node mainnet/cmd/query-pools.ts

run_test "Query Positions" \
  npx ts-node mainnet/cmd/query-positions.ts

# ─── Aggregator Tests (require API running) ──────────────────────────────────

if curl -sf http://localhost:${MNM_API_PORT:-3080}/health > /dev/null 2>&1; then
  run_test "Quote API" \
    npx ts-node mainnet/cmd/aggregator/test-quote-api.ts

  run_test "Jupiter Format" \
    npx ts-node mainnet/cmd/aggregator/test-jupiter-format.ts
else
  skip_test "Quote API (API not running)"
  skip_test "Jupiter Format (API not running)"
fi

# ─── Write Tests (only with --full) ─────────────────────────────────────────

if $FULL; then
  echo ""
  echo "⚠️  Running write tests — these send real mainnet transactions!"
  echo ""

  # These need a pool address — skip if none found
  POOL=$(npx ts-node -e "
    const { Connection, PublicKey } = require('@solana/web3.js');
    (async () => {
      const c = new Connection(process.env.MNM_RPC_URL || 'https://mnm-solanam-f41a.mainnet.rpcpool.com/b2c7e0db-0000-472e-9b1d-87261a99acea');
      const accts = await c.getProgramAccounts(new PublicKey('MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5'), { filters: [{ dataSize: 384 }] });
      if (accts.length > 0) console.log(accts[0].pubkey.toBase58());
    })();
  " 2>/dev/null || true)

  if [ -n "$POOL" ]; then
    run_test "Test Swap (dry-run)" \
      npx ts-node mainnet/cmd/test-swap.ts --pool "$POOL" --amount 1000 --dry-run

    if [ -z "$DRY_RUN" ]; then
      run_test "Test Swap (live)" \
        npx ts-node mainnet/cmd/test-swap.ts --pool "$POOL" --amount 1000
    fi
  else
    skip_test "Swap tests (no pools found)"
  fi
else
  skip_test "Test Swap"
  skip_test "Test Add Liquidity"
  skip_test "Test Remove Liquidity"
  skip_test "Test Claim Fees"
  skip_test "Compare Quotes"
fi

# ─── Summary ─────────────────────────────────────────────────────────────────

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  RESULTS: ✅ $PASS passed | ❌ $FAIL failed | ⏭️ $SKIP skipped"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

exit $FAIL
