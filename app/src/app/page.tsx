'use client';

import { useRouter } from 'next/navigation';
import { DEMO_POOL_ADDRESS } from '@/lib/constants';

export default function Home() {
  const router = useRouter();

  return (
    <div className="relative min-h-[calc(100vh-4rem)] flex flex-col items-center overflow-hidden -mx-4 -mt-6 px-4">
      {/* Ambient glow background */}
      <div
        className="absolute inset-0 bg-hero-glow animate-gradient-shift pointer-events-none"
        style={{ backgroundSize: '200% 200%' }}
      />

      {/* Grid overlay */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.03]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.3) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.3) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          animation: 'grid-scroll 25s linear infinite',
        }}
      />

      {/* ── Hero Section ─────────────────────────── */}
      <section className="relative z-10 flex flex-col items-center pt-24 pb-16 max-w-3xl mx-auto text-center">
        {/* Abstract bin visualization */}
        <div
          className="flex items-end gap-1 mb-10 animate-slide-up"
          style={{ animationDelay: '0ms', animationFillMode: 'both' }}
        >
          {[28, 48, 72, 96, 72, 56, 36, 20].map((h, i) => (
            <div
              key={i}
              className="w-2 rounded-sm animate-float"
              style={{
                height: `${h}px`,
                background:
                  i === 3
                    ? 'var(--m-accent)'
                    : i === 2 || i === 4
                      ? 'var(--m-bin-adjacent)'
                      : 'var(--m-bin-distant)',
                animationDelay: `${i * 150}ms`,
              }}
            />
          ))}
        </div>

        {/* Tagline */}
        <p
          className="text-m-text-secondary text-sm font-mono uppercase tracking-widest mb-4 animate-slide-up"
          style={{ animationDelay: '80ms', animationFillMode: 'both' }}
        >
          Liquidity that moves.
        </p>

        {/* Title */}
        <h1
          className="text-7xl sm:text-8xl font-heading font-bold gradient-text mb-4 animate-slide-up"
          style={{ animationDelay: '150ms', animationFillMode: 'both' }}
        >
          MnM
        </h1>

        <p
          className="text-m-text-secondary text-lg max-w-md mb-12 animate-slide-up"
          style={{ animationDelay: '220ms', animationFillMode: 'both' }}
        >
          Dynamic Bin Shifting AMM on Solana
        </p>

        {/* CTA */}
        <div
          className="flex flex-col sm:flex-row items-center gap-4 animate-slide-up"
          style={{ animationDelay: '300ms', animationFillMode: 'both' }}
        >
          <button
            className="px-8 py-3.5 rounded-xl text-base font-semibold
              bg-m-accent text-m-void
              shadow-md shadow-m-accent/20 hover:shadow-lg hover:shadow-m-accent/30
              hover:brightness-110 active:brightness-95
              hover:scale-[1.02] active:scale-[0.98]
              transition-all duration-200 ease-snap cursor-pointer"
            onClick={() => router.push('/pools')}
          >
            Launch App
          </button>
          {DEMO_POOL_ADDRESS && (
            <button
              className="px-6 py-3 rounded-xl text-sm font-medium text-m-accent
                border border-m-accent/30 hover:bg-m-accent/10 hover:border-m-accent/50
                transition-all duration-flow ease-flow animate-pulse-glow cursor-pointer"
              onClick={() => router.push(`/pool/${DEMO_POOL_ADDRESS}`)}
            >
              Try Live Demo &rarr;
            </button>
          )}
        </div>
      </section>

      {/* ── Value Props ──────────────────────────── */}
      <section className="relative z-10 w-full max-w-4xl mx-auto pb-16">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          {[
            {
              title: 'Concentrated Depth',
              desc: 'Liquidity concentrated across 64 bins, maximizing capital efficiency for every trade.',
              delay: '400ms',
            },
            {
              title: 'Autonomous Rebalance',
              desc: 'Bins shift dynamically with price, keeping your liquidity active without manual intervention.',
              delay: '500ms',
            },
            {
              title: 'Sub-150k CU',
              desc: 'Optimized for Solana. Every operation fits within tight compute budgets.',
              delay: '600ms',
            },
          ].map((prop) => (
            <div
              key={prop.title}
              className="glow-card bg-m-surface border border-m-border rounded-xl p-6 animate-slide-up"
              style={{ animationDelay: prop.delay, animationFillMode: 'both' }}
            >
              <h3 className="text-m-text-primary font-heading font-semibold text-lg mb-2">
                {prop.title}
              </h3>
              <p className="text-m-text-secondary text-sm leading-relaxed">
                {prop.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Feature Stats ────────────────────────── */}
      <section className="relative z-10 w-full max-w-3xl mx-auto pb-24">
        <div className="grid grid-cols-3 gap-4">
          {[
            { value: '64', label: 'Bins per Array', delay: '700ms' },
            { value: '4', label: 'Shift Modes', delay: '800ms' },
            { value: '16', label: 'Instructions', delay: '900ms' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="glow-card bg-m-surface border border-m-border rounded-xl p-5 text-center animate-slide-up"
              style={{ animationDelay: stat.delay, animationFillMode: 'both' }}
            >
              <div className="text-2xl font-mono font-semibold text-m-text-primary mb-1">
                {stat.value}
              </div>
              <div className="text-xs text-m-text-tertiary">{stat.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ── Footer ─────────────────────────────── */}
      <footer
        className="relative z-10 w-full border-t border-m-border/50 py-8 animate-slide-up"
        style={{ animationDelay: '1000ms', animationFillMode: 'both' }}
      >
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-m-text-tertiary">
          <span className="font-mono">MnM AMM &mdash; Dynamic Bin Shifting on Solana</span>
          <div className="flex items-center gap-4">
            <button
              className="hover:text-m-text-secondary transition-colors cursor-pointer"
              onClick={() => router.push('/analytics')}
            >
              Analytics
            </button>
            <span className="text-m-border">|</span>
            <a
              href="https://docs.mnm.ag"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-m-text-secondary transition-colors"
            >
              Docs
            </a>
            <span className="text-m-border">|</span>
            <a
              href="https://github.com/JoeStrangeQ/velocity-amm"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-m-text-secondary transition-colors"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
