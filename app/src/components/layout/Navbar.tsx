'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { WalletButton } from './WalletButton';
import { IS_MAINNET } from '@/lib/constants';

const NAV_LINKS = [
  { href: '/pools', label: 'Pools' },
  { href: '/positions', label: 'Positions' },
  { href: '/analytics', label: 'Analytics' },
  { href: '/preflight', label: 'Preflight' },
];

const DOCS_URL = 'https://docs.velocity-amm.com';

export function Navbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  return (
    <nav
      className="sticky top-0 z-50 bg-v-void/80 backdrop-blur-md border-b border-transparent"
      style={{
        borderImage:
          'linear-gradient(90deg, transparent, #00E5FF40, #00FFC840, transparent) 1',
      }}
    >
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="text-xl font-heading font-bold gradient-text hover:opacity-80 transition-opacity"
          >
            Velocity
          </Link>
          {!IS_MAINNET && (
            <span className="text-xs text-v-text-tertiary bg-v-surface-raised rounded-full px-2.5 py-0.5 border border-v-border">
              Devnet
            </span>
          )}

          {/* Desktop nav */}
          <nav className="hidden sm:flex items-center gap-1">
            {NAV_LINKS.map((link) => {
              const isActive = pathname === link.href || pathname.startsWith(link.href + '/');
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`px-3 py-1.5 text-sm rounded-lg transition-all duration-snap ${
                    isActive
                      ? 'text-v-text-primary bg-v-surface-raised'
                      : 'text-v-text-secondary hover:text-v-text-primary hover:bg-v-surface-raised'
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
            <a
              href={DOCS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 text-sm text-v-text-secondary hover:text-v-text-primary hover:bg-v-surface-raised rounded-lg transition-all duration-snap"
            >
              Docs
            </a>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <WalletButton />

          {/* Mobile hamburger */}
          <button
            className="sm:hidden p-2 text-v-text-secondary hover:text-v-text-primary transition-colors"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle menu"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              {mobileOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 9h16.5m-16.5 6.75h16.5" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile menu dropdown */}
      {mobileOpen && (
        <div className="sm:hidden border-t border-v-border bg-v-surface/95 backdrop-blur-md animate-slide-up">
          <div className="px-4 py-3 space-y-1">
            {NAV_LINKS.map((link) => {
              const isActive = pathname === link.href || pathname.startsWith(link.href + '/');
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className={`block px-3 py-2.5 text-sm rounded-lg transition-all duration-snap ${
                    isActive
                      ? 'text-v-text-primary bg-v-surface-raised'
                      : 'text-v-text-secondary hover:text-v-text-primary hover:bg-v-surface-raised'
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
            <a
              href={DOCS_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMobileOpen(false)}
              className="block px-3 py-2.5 text-sm text-v-text-secondary hover:text-v-text-primary hover:bg-v-surface-raised rounded-lg transition-all duration-snap"
            >
              Docs &nearr;
            </a>
          </div>
        </div>
      )}
    </nav>
  );
}
