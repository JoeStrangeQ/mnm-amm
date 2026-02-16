# MnM AMM — Security Checklist

> Run through before every mainnet deploy/upgrade.

## On-Chain Program Security

### Access Control
- [x] **M-01**: Output token accounts validated (owner == user) in `remove_liquidity`, `claim_fees`, `swap`
- [x] **L-02**: Shift cooldown bypass fixed — `pool.load_mut()` + `last_shift_slot` updated after moves
- [x] Admin-only instructions gated by `admin` signer constraint
- [ ] Pool authority cannot drain user funds (verify: admin can only adjust parameters, not move tokens)
- [ ] Verify `close_position` returns all lamports to position owner, not arbitrary recipient

### Arithmetic Safety
- [ ] No unchecked arithmetic in swap path (`checked_mul`, `checked_div`, `checked_add`, `checked_sub`)
- [ ] Fee calculation cannot overflow (verify max fee_rate * max amount fits u128)
- [ ] Bin price math uses Q64.64 fixed-point — verify no precision loss at boundary bins
- [ ] `active_bin_id` bounds checked (i32 range, valid bin index)

### Account Validation
- [ ] All PDA seeds verified (pool, bin_array, tick_map, vaults use canonical derivation)
- [ ] Token vault accounts validated as SPL token accounts owned by pool PDA
- [ ] Position account validated as owned by program
- [ ] Bin array index validated against pool's bin_step

### Reentrancy & Ordering
- [ ] CPI calls (token transfers) happen AFTER state updates
- [ ] No external CPIs except SPL Token program
- [ ] Swap state fully committed before fee distribution

### Economic Attacks
- [ ] Sandwich resistance: bin shifting makes MEV harder but verify no new vectors
- [ ] Flash loan resistance: single-tx add+remove doesn't extract value
- [ ] Price manipulation: verify active_bin update logic can't be gamed with dust deposits
- [ ] Fee extraction: verify claimed fees match accumulated (no double-claim)

## Off-Chain / API Security

### Aggregator API (`amm-api`)
- [ ] No admin endpoints exposed (read-only: `/quote`, `/swap`, `/pools`, `/health`)
- [ ] Rate limiting configured (when deployed publicly)
- [ ] RPC URL not leaked in responses
- [ ] CORS policy appropriate for production

### Frontend
- [ ] No private keys in client bundle
- [ ] RPC URL is non-sensitive (rate-limited project key, not admin)
- [ ] Wallet adapter: only signs transactions user approves
- [ ] No `eval()` or dynamic code execution
- [ ] CSP headers set in Vercel config

### Key Management
- [x] Deploy authority in `~/.config/solana/mnm-mainnet/` (NOT in repo)
- [x] Backup in 1Password vault "Nemmie TG Keys"
- [ ] Seed phrases never logged or transmitted
- [ ] Git history clean of secrets: `git log -p --all -S "seed\|mnemonic\|private" -- '*.ts' '*.rs'`

## Dependency Security

### Rust
- [x] `cargo audit` clean (2 info-level transitive from solana — accepted)
- [ ] `Cargo.lock` committed (reproducible builds)
- [ ] No `unsafe` blocks outside bytemuck Pod impls

### JavaScript
- [x] `npm audit` — 33 transitive from WalletConnect→lodash (accepted, no fix available)
- [ ] `package-lock.json` committed
- [ ] No postinstall scripts from untrusted packages

## Network Security

- [ ] Mainnet RPC: Triton/Helius with API key (not public RPC)
- [ ] RPC key scoped to read + sendTransaction only
- [ ] Websocket connections use WSS only
- [ ] No HTTP (only HTTPS) in production frontend

## Incident Response

1. **Critical exploit found**: Deploy patched binary immediately via upgrade flow
2. **Key compromised**: Transfer upgrade authority to new keypair ASAP
3. **Drain in progress**: If all else fails, use `--final` to freeze program (irreversible)
4. **Frontend compromised**: Revert Vercel deployment, rotate RPC keys
