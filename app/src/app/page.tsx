'use client';

import { useRouter } from 'next/navigation';
import Image from 'next/image';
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

        {/* Logo */}
        <div
          className="mb-4 animate-slide-up"
          style={{ animationDelay: '120ms', animationFillMode: 'both' }}
        >
          <Image
            src="/logo.png"
            alt="MnM"
            width={48}
            height={48}
            className="rounded-lg drop-shadow-[0_0_16px_rgba(168,102,221,0.4)]"
          />
        </div>

        {/* Title */}
        <h1
          className="text-7xl sm:text-8xl font-heading font-bold gradient-text mb-4 animate-slide-up drop-shadow-[0_0_32px_rgba(168,102,221,0.2)]"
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
            className="px-8 py-3.5 rounded-full text-base font-semibold
              btn-cta
              shadow-lg shadow-m-accent-hot/10 hover:shadow-xl hover:shadow-m-accent-hot/15
              hover:scale-[1.02] active:scale-[0.98]
              transition-all duration-200 ease-snap cursor-pointer
              inline-flex items-center gap-2"
            onClick={() => router.push('/pools')}
          >
            Launch App
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="transition-transform group-hover:translate-x-0.5">
              <path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
          {DEMO_POOL_ADDRESS && (
            <button
              className="px-6 py-3 rounded-full text-sm font-medium text-m-text-primary
                bg-white/[0.03] border border-white/[0.1] hover:bg-white/[0.06] hover:border-white/[0.18]
                hover:scale-[1.02] active:scale-[0.98]
                transition-all duration-flow ease-flow cursor-pointer"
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
              className="group relative bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8 min-h-[180px] animate-slide-up
                hover:border-white/[0.12] transition-all duration-flow ease-flow backdrop-blur-sm"
              style={{ animationDelay: prop.delay, animationFillMode: 'both' }}
            >
              {/* Gradient border overlay on hover */}
              <div className="absolute inset-0 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity duration-flow pointer-events-none"
                style={{
                  background: 'linear-gradient(135deg, var(--m-accent), var(--m-accent-hot))',
                  padding: '1px',
                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  maskComposite: 'exclude',
                  WebkitMaskComposite: 'xor',
                }}
              />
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
              className="bg-white/[0.02] border border-white/[0.06] rounded-2xl p-5 text-center animate-slide-up backdrop-blur-sm hover:border-white/[0.1] transition-all duration-flow"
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
        className="relative z-10 w-full border-t border-white/[0.04] py-8 animate-slide-up"
        style={{ animationDelay: '1000ms', animationFillMode: 'both' }}
      >
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-m-text-tertiary">
          <span className="font-mono">MnM AMM &mdash; Dynamic Bin Shifting on Solana</span>
          <div className="flex items-center gap-4">
            <button
              className="relative hover:text-m-text-secondary transition-colors cursor-pointer group"
              onClick={() => router.push('/analytics')}
            >
              Analytics
              <span className="absolute bottom-0 left-0 w-0 h-px bg-m-text-secondary transition-all duration-200 group-hover:w-full" />
            </button>
            <span className="text-m-border">|</span>
            <a
              href="https://mnm-57f4e8a8.mintlify.app/introduction"
              target="_blank"
              rel="noopener noreferrer"
              className="relative hover:text-m-text-secondary transition-colors group"
            >
              Docs
              <span className="absolute bottom-0 left-0 w-0 h-px bg-m-text-secondary transition-all duration-200 group-hover:w-full" />
            </a>
            <span className="text-m-border">|</span>
            <a
              href="https://github.com/JoeStrangeQ/velocity-amm"
              target="_blank"
              rel="noopener noreferrer"
              className="relative hover:text-m-text-secondary transition-colors group"
            >
              GitHub
              <span className="absolute bottom-0 left-0 w-0 h-px bg-m-text-secondary transition-all duration-200 group-hover:w-full" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
