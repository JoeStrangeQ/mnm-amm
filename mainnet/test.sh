#!/usr/bin/env bash
set -euo pipefail

# MnM AMM Mainnet Test Suite
# Run before every deploy/upgrade

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'
PASS="${GREEN}✓${NC}"
FAIL="${RED}✗${NC}"
WARN="${YELLOW}!${NC}"

ERRORS=0
cd "$(dirname "$0")/.."

echo "═══════════════════════════════════════════════"
echo "  MnM AMM — Mainnet Pre-Deploy Test Suite"
echo "═══════════════════════════════════════════════"
echo ""

# ── 1. Program ID Consistency ────────────────────
echo "▸ Program ID Consistency"
MAINNET_ID="MnMRzPXhhuFFzfXvffkMGeodBqY7hnaqNpQcYGeREi5"

check_id() {
  local file=$1 desc=$2
  if grep -q "$MAINNET_ID" "$file" 2>/dev/null; then
    echo -e "  ${PASS} ${desc}"
  else
    echo -e "  ${FAIL} ${desc} — missing mainnet ID"
    ((ERRORS++))
  fi
}

check_id "Anchor.toml" "Anchor.toml [programs.mainnet]"
check_id "app/.env.production" "app/.env.production"
check_id "app/sdk/idl.ts" "app/sdk/idl.ts"
check_id "sdk/src/idl.ts" "sdk/src/idl.ts"
check_id "sdk/src/constants.ts" "sdk/src/constants.ts (PROGRAM_ID)"
check_id "crates/amm-cpi/src/lib.rs" "amm-cpi PROGRAM_ID"
check_id "app/src/lib/constants.ts" "app constants.ts"

# ── 2. No Secrets in Source ──────────────────────
echo ""
echo "▸ Secret Scan"
SECRETS=$(grep -rn "private_key\|secret_key\|mnemonic\|seed_phrase" --include="*.ts" --include="*.tsx" --include="*.rs" app/src/ sdk/src/ crates/ programs/ 2>/dev/null | grep -v "node_modules" | grep -v "// " || true)
if [ -z "$SECRETS" ]; then
  echo -e "  ${PASS} No secrets in source"
else
  echo -e "  ${FAIL} Potential secrets found:"
  echo "$SECRETS" | head -5
  ((ERRORS++))
fi

# ── 3. Deploy Key Safety ─────────────────────────
echo ""
echo "▸ Deploy Key Safety"
if [ -f ~/.config/solana/mnm-mainnet/deploy-authority.json ]; then
  echo -e "  ${PASS} Deploy authority exists"
else
  echo -e "  ${FAIL} Deploy authority not found"
  ((ERRORS++))
fi

if [ -f ~/.config/solana/mnm-mainnet/program-keypair.json ]; then
  echo -e "  ${PASS} Program keypair exists"
else
  echo -e "  ${FAIL} Program keypair not found"
  ((ERRORS++))
fi

# Verify keys NOT in repo
LEAKED=$(find . -name "*.json" -path "*/mnm-mainnet/*" 2>/dev/null | grep -v node_modules || true)
if [ -z "$LEAKED" ]; then
  echo -e "  ${PASS} No keypairs in repo directory"
else
  echo -e "  ${FAIL} Keypair files found in repo!"
  echo "$LEAKED"
  ((ERRORS++))
fi

# ── 4. Rust Tests ────────────────────────────────
echo ""
echo "▸ Rust Tests (cargo test)"

if cargo test -p mnm-amm --quiet 2>&1 | tail -1 | grep -q "ok"; then
  echo -e "  ${PASS} mnm-amm tests pass"
else
  echo -e "  ${FAIL} mnm-amm tests FAILED"
  ((ERRORS++))
fi

if cargo test -p mnm-amm-core --quiet 2>&1 | tail -1 | grep -q "ok"; then
  echo -e "  ${PASS} mnm-amm-core tests pass"
else
  echo -e "  ${FAIL} mnm-amm-core tests FAILED"
  ((ERRORS++))
fi

if cargo test -p mnm-amm-cpi --quiet 2>&1 | tail -1 | grep -q "ok"; then
  echo -e "  ${PASS} mnm-amm-cpi tests pass"
else
  echo -e "  ${FAIL} mnm-amm-cpi tests FAILED"
  ((ERRORS++))
fi

# ── 5. Anchor Build ──────────────────────────────
echo ""
echo "▸ Anchor Build"
if anchor build 2>&1 | grep -q "Finished"; then
  echo -e "  ${PASS} anchor build clean"
else
  echo -e "  ${FAIL} anchor build failed"
  ((ERRORS++))
fi

# ── 6. Frontend Build ────────────────────────────
echo ""
echo "▸ Frontend Build"
if (cd app && npm run build 2>&1 | tail -1 | grep -q "Collecting\|Finalizing\|Route"); then
  echo -e "  ${PASS} Next.js build clean"
else
  echo -e "  ${FAIL} Next.js build failed"
  ((ERRORS++))
fi

# ── 7. Cargo Audit ───────────────────────────────
echo ""
echo "▸ Dependency Audit"
AUDIT_OUT=$(cargo audit 2>&1 || true)
CRITICAL=$(echo "$AUDIT_OUT" | grep -c "critical\|high" || true)
if [ "$CRITICAL" -eq 0 ]; then
  echo -e "  ${PASS} No critical/high vulns"
else
  echo -e "  ${FAIL} ${CRITICAL} critical/high vulnerabilities"
  ((ERRORS++))
fi

# ── 8. RPC Config ────────────────────────────────
echo ""
echo "▸ RPC Configuration"
if grep -q "mainnet" app/.env.production 2>/dev/null; then
  echo -e "  ${PASS} Production env points to mainnet"
else
  echo -e "  ${FAIL} Production env missing mainnet RPC"
  ((ERRORS++))
fi

if grep -q "devnet" app/.env.production 2>/dev/null; then
  echo -e "  ${FAIL} Production env contains devnet reference!"
  ((ERRORS++))
else
  echo -e "  ${PASS} No devnet in production env"
fi

# ── Summary ──────────────────────────────────────
echo ""
echo "═══════════════════════════════════════════════"
if [ "$ERRORS" -eq 0 ]; then
  echo -e "  ${GREEN}ALL CHECKS PASSED${NC} — Ready for mainnet deploy"
else
  echo -e "  ${RED}${ERRORS} CHECK(S) FAILED${NC} — Fix before deploying"
fi
echo "═══════════════════════════════════════════════"

exit $ERRORS
