'use client';

import { useMemo } from 'react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Spinner } from '@/components/ui/Spinner';
import { usePreflight } from '@/hooks/usePreflight';
import { IS_MAINNET, NETWORK } from '@/lib/constants';
import {
  countByStatus,
  panelAggregateStatus,
  type PreflightPanel,
  type PreflightCheck,
  type CheckStatus,
} from '@/lib/preflight-checks';

/* ── Status Helpers ───────────────────────────────────────────── */

const statusConfig: Record<CheckStatus, { dot: string; badge: 'success' | 'error' | 'warning' | 'info' | 'default' }> = {
  pass: { dot: 'bg-m-accent-hot', badge: 'success' },
  fail: { dot: 'bg-m-accent-danger', badge: 'error' },
  warn: { dot: 'bg-m-accent-warn', badge: 'warning' },
  loading: { dot: 'bg-m-accent', badge: 'info' },
  skip: { dot: 'bg-m-text-tertiary', badge: 'default' },
};

const panelBorderColor: Record<CheckStatus, string> = {
  pass: 'border-l-m-accent-hot',
  fail: 'border-l-m-accent-danger',
  warn: 'border-l-m-accent-warn',
  loading: 'border-l-m-accent',
  skip: 'border-l-white/[0.06]',
};

const panelIcons: Record<string, string> = {
  cpu: '\u{1F9E0}',
  '{}': '\u{1F4E6}',
  shield: '\u{1F6E1}',
  monitor: '\u{1F5A5}',
  book: '\u{1F4D6}',
  flask: '\u{1F9EA}',
  rocket: '\u{1F680}',
  verified: '\u{2714}\u{FE0F}',
  chart: '\u{1F4C8}',
};

/* ── ScoreRing ────────────────────────────────────────────────── */

function ScoreRing({ score, total }: { score: number; total: number }) {
  const pct = total > 0 ? (score / total) * 100 : 0;
  const r = 20;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (pct / 100) * circumference;
  const color = pct === 100 ? 'var(--m-accent-hot)' : pct >= 80 ? 'var(--m-accent)' : 'var(--m-accent-danger)';

  return (
    <svg width="56" height="56" viewBox="0 0 56 56" className="shrink-0">
      <circle
        cx="28" cy="28" r={r}
        fill="none"
        stroke="rgba(255,255,255,0.06)"
        strokeWidth="3"
      />
      <circle
        cx="28" cy="28" r={r}
        fill="none"
        stroke={color}
        strokeWidth="3"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform="rotate(-90 28 28)"
        className="transition-all duration-1000 ease-out"
      />
      <text
        x="28" y="31"
        textAnchor="middle"
        className="text-[10px] font-mono"
        fill="var(--m-text-primary)"
      >
        {score}/{total}
      </text>
    </svg>
  );
}

/* ── SummaryBar ───────────────────────────────────────────────── */

function SummaryBar({ panels }: { panels: PreflightPanel[] }) {
  const counts = useMemo(() => countByStatus(panels), [panels]);
  const total = counts.pass + counts.fail + counts.warn + counts.skip;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <ScoreRing score={counts.pass} total={total} />
      <div className="flex flex-wrap gap-2">
        {counts.pass > 0 && (
          <Badge variant="success" dot>{counts.pass} Pass</Badge>
        )}
        {counts.warn > 0 && (
          <Badge variant="warning" dot>{counts.warn} Warn</Badge>
        )}
        {counts.fail > 0 && (
          <Badge variant="error" dot>{counts.fail} Fail</Badge>
        )}
        {counts.loading > 0 && (
          <Badge variant="info" dot>{counts.loading} Loading</Badge>
        )}
        {counts.skip > 0 && (
          <Badge variant="default">{counts.skip} Skip</Badge>
        )}
      </div>
    </div>
  );
}

/* ── CheckRow ─────────────────────────────────────────────────── */

function CheckRow({ check }: { check: PreflightCheck }) {
  const cfg = statusConfig[check.status];
  return (
    <div className="flex items-start gap-3 py-1.5">
      <div className="mt-1.5 shrink-0">
        {check.status === 'loading' ? (
          <Spinner size="sm" />
        ) : (
          <span className={`block w-2 h-2 rounded-full ${cfg.dot} ${check.status === 'pass' ? '' : 'animate-pulse'}`} />
        )}
      </div>
      <div className="min-w-0">
        <div className="text-sm text-m-text-primary font-medium">{check.label}</div>
        {check.detail && (
          <div className="text-xs text-m-text-tertiary mt-0.5 break-words">{check.detail}</div>
        )}
      </div>
    </div>
  );
}

/* ── CheckPanel ───────────────────────────────────────────────── */

function CheckPanel({
  panel,
  delay,
  fullWidth = false,
}: {
  panel: PreflightPanel;
  delay: string;
  fullWidth?: boolean;
}) {
  const aggStatus = panelAggregateStatus(panel);
  const borderClass = panelBorderColor[aggStatus];
  const icon = panelIcons[panel.icon] || panel.icon;

  return (
    <div
      className={`animate-slide-up ${fullWidth ? 'col-span-full' : ''}`}
      style={{ animationDelay: delay, animationFillMode: 'both' }}
    >
      <Card className={`border-l-4 ${borderClass}`}>
        <div className="flex items-center gap-2 mb-4">
          <span className="text-lg">{icon}</span>
          <h3 className="text-sm font-heading font-semibold text-m-text-primary">
            {panel.title}
          </h3>
          <Badge variant={statusConfig[aggStatus].badge} className="ml-auto">
            {aggStatus === 'pass' ? 'All Clear' : aggStatus === 'loading' ? 'Checking...' : aggStatus.toUpperCase()}
          </Badge>
        </div>
        <div className={`space-y-0.5 ${fullWidth ? 'grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-0.5' : ''}`}>
          {panel.checks.map((check) => (
            <CheckRow key={check.id} check={check} />
          ))}
        </div>
      </Card>
    </div>
  );
}

/* ── Main Page ────────────────────────────────────────────────── */

export default function PreflightPage() {
  const { panels, loading } = usePreflight();

  return (
    <div className="max-w-5xl mx-auto">
      {/* Header */}
      <div
        className="mb-8 animate-slide-up"
        style={{ animationDelay: '0ms', animationFillMode: 'both' }}
      >
        <div className="flex items-center gap-3 mb-2">
          <h1 className="text-3xl font-heading font-bold text-m-text-primary">
            Preflight Command Center
          </h1>
          <Badge variant={IS_MAINNET ? 'success' : 'info'} dot>
            {IS_MAINNET ? 'Mainnet' : 'Devnet'}
          </Badge>
        </div>
        <p className="text-m-text-secondary">
          Pre-mainnet readiness dashboard — all systems must be green before deploy.
        </p>
      </div>

      {/* Summary Bar */}
      {panels.length > 0 && (
        <div
          className="mb-8 animate-slide-up"
          style={{ animationDelay: '50ms', animationFillMode: 'both' }}
        >
          <Card>
            <SummaryBar panels={panels} />
          </Card>
        </div>
      )}

      {/* Panel Grid */}
      {panels.length === 0 ? (
        <div className="flex items-center justify-center py-24">
          <Spinner size="lg" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {panels.map((panel, i) => (
            <CheckPanel
              key={panel.id}
              panel={panel}
              delay={`${100 + i * 80}ms`}
              fullWidth={panel.id === 'mainnet'}
            />
          ))}
        </div>
      )}

      {/* Footer hint */}
      <div
        className="mt-8 text-center text-xs text-m-text-tertiary animate-slide-up"
        style={{ animationDelay: '800ms', animationFillMode: 'both' }}
      >
        <span className="font-mono">
          Run <code className="text-m-accent">yarn test</code> locally to verify all 39 bankrun tests pass.
        </span>
      </div>
    </div>
  );
}
