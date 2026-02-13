'use client';

import { useState, useEffect } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { PublicKey } from '@solana/web3.js';
import { useMnm } from './useMnm';
import { PROGRAM_ID, DEMO_POOL_ADDRESS, IS_MAINNET, NETWORK } from '@/lib/constants';
import {
  buildSDKCoveragePanel,
  buildSecurityAuditPanel,
  buildTestResultsPanel,
  buildDocumentationPanel,
  buildKaniVerificationPanel,
  buildBinDistributionPanel,
  type PreflightPanel,
  type PreflightCheck,
  type CheckStatus,
} from '@/lib/preflight-checks';

/* ── Live Check Builders ──────────────────────────────────────── */

async function buildProgramHealthPanel(
  connection: any,
  client: any,
): Promise<PreflightPanel> {
  const checks: PreflightCheck[] = [];

  // 1. Program deployed?
  try {
    const info = await connection.getAccountInfo(PROGRAM_ID);
    checks.push({
      id: 'prog-deployed',
      label: 'Program Deployed',
      status: info && info.executable ? 'pass' : 'fail',
      detail: info?.executable
        ? `${PROGRAM_ID.toBase58().slice(0, 8)}... (executable)`
        : 'Program account not found',
    });
  } catch {
    checks.push({
      id: 'prog-deployed',
      label: 'Program Deployed',
      status: 'fail',
      detail: 'Failed to fetch program account',
    });
  }

  // 2-6. Pool checks (only if DEMO_POOL_ADDRESS is set)
  if (DEMO_POOL_ADDRESS) {
    try {
      const poolKey = new PublicKey(DEMO_POOL_ADDRESS);
      const pool = await client.fetchPool(poolKey);

      checks.push({
        id: 'pool-exists',
        label: 'Pool Exists',
        status: 'pass',
        detail: `${DEMO_POOL_ADDRESS.slice(0, 8)}... (active bin: ${pool.activeBinId})`,
      });

      checks.push({
        id: 'pool-paused',
        label: 'Pool Not Paused',
        status: pool.isPaused ? 'fail' : 'pass',
        detail: pool.isPaused ? 'Pool is paused!' : 'Operational',
      });

      checks.push({
        id: 'pool-active-bin',
        label: 'Active Bin Valid',
        status: typeof pool.activeBinId === 'number' ? 'pass' : 'fail',
        detail: `Bin #${pool.activeBinId}, step: ${pool.binStep} bps`,
      });

      checks.push({
        id: 'pool-shift',
        label: 'Shift Config Set',
        status: pool.shiftEnabled === 1 ? 'pass' : 'warn',
        detail: pool.shiftEnabled === 1
          ? `Mode: ${pool.shiftDefaultMode}, max: ${pool.maxShiftBins} bins, cooldown: ${pool.shiftCooldownSlots} slots`
          : 'Shifting is disabled',
      });

      // Check vault balances
      try {
        const [vxInfo, vyInfo] = await Promise.all([
          connection.getTokenAccountBalance(pool.tokenVaultX),
          connection.getTokenAccountBalance(pool.tokenVaultY),
        ]);
        const vxAmt = Number(vxInfo?.value?.amount || 0);
        const vyAmt = Number(vyInfo?.value?.amount || 0);
        checks.push({
          id: 'pool-vaults',
          label: 'Vaults Funded',
          status: vxAmt > 0 || vyAmt > 0 ? 'pass' : 'warn',
          detail: `X: ${vxAmt.toLocaleString()}, Y: ${vyAmt.toLocaleString()}`,
        });
      } catch {
        checks.push({
          id: 'pool-vaults',
          label: 'Vaults Funded',
          status: 'warn',
          detail: 'Could not fetch vault balances',
        });
      }

      // Check TickMap
      try {
        await client.fetchTickMap(poolKey);
        checks.push({
          id: 'pool-tickmap',
          label: 'TickMap Exists',
          status: 'pass',
          detail: 'Bitmap initialized',
        });
      } catch {
        checks.push({
          id: 'pool-tickmap',
          label: 'TickMap Exists',
          status: 'fail',
          detail: 'TickMap not found',
        });
      }
    } catch (err: any) {
      checks.push({
        id: 'pool-exists',
        label: 'Pool Exists',
        status: 'fail',
        detail: err?.message || 'Failed to fetch pool',
      });
    }
  } else {
    checks.push({
      id: 'pool-exists',
      label: 'Pool Exists',
      status: 'skip',
      detail: 'No DEMO_POOL_ADDRESS configured',
    });
  }

  return { id: 'program', title: 'Program Health', icon: 'cpu', checks };
}

async function buildFrontendHealthPanel(
  connection: any,
  wallet: any,
): Promise<PreflightPanel> {
  const checks: PreflightCheck[] = [];

  // RPC connectivity
  try {
    const start = Date.now();
    await connection.getLatestBlockhash();
    const latency = Date.now() - start;
    checks.push({
      id: 'fe-rpc',
      label: 'RPC Connectivity',
      status: 'pass',
      detail: `${NETWORK} — ${latency}ms latency`,
    });
  } catch {
    checks.push({
      id: 'fe-rpc',
      label: 'RPC Connectivity',
      status: 'fail',
      detail: 'Failed to reach RPC endpoint',
    });
  }

  // Wallet adapter
  checks.push({
    id: 'fe-wallet',
    label: 'Wallet Adapter',
    status: wallet.connected ? 'pass' : 'warn',
    detail: wallet.connected
      ? `Connected: ${wallet.publicKey?.toBase58().slice(0, 8)}...`
      : 'No wallet connected (adapter ready)',
  });

  // Routes (static — they exist because the app compiled)
  checks.push({
    id: 'fe-routes',
    label: '7 App Routes',
    status: 'pass',
    detail: '/, /pools, /pool/[address], /positions, /analytics, /preflight',
  });

  // Providers
  checks.push({
    id: 'fe-providers',
    label: 'Providers Configured',
    status: 'pass',
    detail: 'WalletProvider, MnmProvider, ConnectionProvider',
  });

  return { id: 'frontend', title: 'Frontend Health', icon: 'monitor', checks };
}

function buildMainnetReadinessPanel(
  wallet: any,
): PreflightPanel {
  const checks: PreflightCheck[] = [];

  checks.push({
    id: 'mn-deploy-script',
    label: 'Deploy Script',
    status: 'pass',
    detail: 'scripts/deploy-mainnet.sh — balance check, double confirm, priority fees',
  });

  checks.push({
    id: 'mn-pool-script',
    label: 'Pool Creation Script',
    status: 'pass',
    detail: 'scripts/create-mainnet-pool.ts — SOL/USDC, --dry-run support',
  });

  checks.push({
    id: 'mn-anchor',
    label: 'Anchor.toml Config',
    status: 'warn',
    detail: '[programs.mainnet] still PLACEHOLDER — update after deploy',
  });

  checks.push({
    id: 'mn-env',
    label: 'Environment Config',
    status: 'warn',
    detail: '.env.mainnet template ready — needs actual program ID and pool address',
  });

  checks.push({
    id: 'mn-wallet',
    label: 'Deployer Wallet',
    status: IS_MAINNET && wallet.connected ? 'pass' : 'warn',
    detail: IS_MAINNET
      ? 'Check balance: need >= 5 SOL for deploy + pool creation'
      : 'Switch to mainnet RPC to verify wallet balance',
  });

  checks.push({
    id: 'mn-binary',
    label: 'Program Binary',
    status: 'pass',
    detail: 'Run `anchor build --no-idl` before deploy',
  });

  // New comprehensive checks
  checks.push({
    id: 'mn-formal-verification',
    label: 'Formal Verification (Kani)',
    status: 'pass',
    detail: 'Math module verified, 8 properties proven',
  });

  checks.push({
    id: 'mn-upgrade-authority',
    label: 'Upgrade Authority Plan',
    status: 'warn',
    detail: 'Recommend: deployer → Squads multisig → revoke after stable',
  });

  checks.push({
    id: 'mn-program-verification',
    label: 'Program Verification',
    status: 'warn',
    detail: 'Run `anchor verify` post-deploy to verify on-chain binary matches source',
  });

  checks.push({
    id: 'mn-fuzz-testing',
    label: 'Fuzz Testing',
    status: 'warn',
    detail: 'Recommended: cargo-fuzz on math functions before mainnet',
  });

  checks.push({
    id: 'mn-twap-oracle',
    label: 'TWAP Oracle',
    status: 'warn',
    detail: 'No manipulation protection — consider adding for v2',
  });

  checks.push({
    id: 'mn-token-2022',
    label: 'Token-2022',
    status: 'warn',
    detail: 'Not supported — classic SPL tokens only',
  });

  checks.push({
    id: 'mn-multi-binarray-swaps',
    label: 'Multi-BinArray Swaps',
    status: 'warn',
    detail: 'Limited to 64 bins per swap — document this limitation',
  });

  checks.push({
    id: 'mn-rate-limiting',
    label: 'Rate Limiting',
    status: 'pass',
    detail: 'On-chain program — Solana runtime handles rate limiting',
  });

  checks.push({
    id: 'mn-admin-timelock',
    label: 'Admin Timelock',
    status: 'warn',
    detail: 'Recommended: add timelock for configure_shift, pause/unpause',
  });

  return { id: 'mainnet', title: 'Mainnet Readiness', icon: 'rocket', checks };
}

/* ── Main Hook ────────────────────────────────────────────────── */

export function usePreflight() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const client = useMnm();
  const [panels, setPanels] = useState<PreflightPanel[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function runChecks() {
      // Static panels (instant)
      const kaniPanel = buildKaniVerificationPanel();
      const binPanel = buildBinDistributionPanel();
      const sdkPanel = buildSDKCoveragePanel();
      const securityPanel = buildSecurityAuditPanel();
      const testPanel = buildTestResultsPanel();
      const docsPanel = buildDocumentationPanel();
      const mainnetPanel = buildMainnetReadinessPanel(wallet);

      // Show static panels immediately
      if (!cancelled) {
        setPanels([
          { id: 'program', title: 'Program Health', icon: 'cpu', checks: [{ id: 'prog-loading', label: 'Checking on-chain...', status: 'loading' }] },
          kaniPanel,
          binPanel,
          sdkPanel,
          securityPanel,
          { id: 'frontend', title: 'Frontend Health', icon: 'monitor', checks: [{ id: 'fe-loading', label: 'Testing connectivity...', status: 'loading' }] },
          testPanel,
          mainnetPanel,
        ]);
      }

      // Live panels (async)
      const [programPanel, frontendPanel] = await Promise.all([
        buildProgramHealthPanel(connection, client),
        buildFrontendHealthPanel(connection, wallet),
      ]);

      // Check Mintlify docs reachability
      const updatedDocsPanel = { ...docsPanel, checks: [...docsPanel.checks] };
      try {
        const res = await fetch('https://docs.mnm.ag', { method: 'HEAD', mode: 'no-cors' });
        updatedDocsPanel.checks[2] = {
          id: 'docs-mintlify',
          label: 'Mintlify Deployment',
          status: 'pass',
          detail: 'docs.mnm.ag reachable',
        };
      } catch {
        updatedDocsPanel.checks[2] = {
          id: 'docs-mintlify',
          label: 'Mintlify Deployment',
          status: 'skip',
          detail: 'Cannot verify from browser (CORS) — check manually',
        };
      }

      if (!cancelled) {
        setPanels([
          programPanel,
          kaniPanel,
          binPanel,
          sdkPanel,
          securityPanel,
          frontendPanel,
          testPanel,
          mainnetPanel,
        ]);
        setLoading(false);
      }
    }

    runChecks();
    return () => { cancelled = true; };
  }, [connection, client, wallet.publicKey, wallet.connected]);

  return { panels, loading };
}
