'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { WalletButton } from './WalletButton';
import { IS_MAINNET } from '@/lib/constants';

const NAV_LINKS = [
  { href: '/pools', label: 'Pools' },
  { href: '/positions', label: 'Positions' },
  { href: '/analytics', label: 'Analytics' },
  { href: '/backtest', label: 'Backtest' },
];

const DOCS_URL = 'https://mnm-57f4e8a8.mintlify.app/introduction';

export function Navbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  return (
    <nav
      className="sticky top-0 z-50 bg-m-void/80 backdrop-blur-md border-b border-transparent"
      style={{
        borderImage:
          'linear-gradient(90deg, transparent, var(--m-accent-dim), rgba(182, 209, 98, 0.15), transparent) 1',
      }}
    >
      <div className="max-w-7xl mx-auto px-3 md:px-4 h-16 flex items-center justify-between">
        <div className="flex items-center gap-3 md:gap-6 min-w-0">
          <Link
            href="/"
            className="flex items-center gap-2 hover:opacity-90 hover:drop-shadow-[0_0_8px_rgba(168,102,221,0.5)] transition-opacity flex-shrink-0"
          >
            <Image src="/logo.png" alt="MnM" width={36} height={36} className="rounded-sm" />
          </Link>
          {!IS_MAINNET && (
            <span className="text-xs text-m-text-tertiary bg-white/[0.04] rounded-full px-2.5 py-0.5 border border-white/[0.08] flex-shrink-0">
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
                  className={`px-3 lg:px-4 py-1.5 text-sm rounded-full transition-all duration-snap ${
                    isActive
                      ? 'text-m-text-primary bg-white/[0.06] border border-white/[0.1]'
                      : 'text-m-text-secondary hover:text-m-text-primary hover:bg-white/[0.04] border border-transparent'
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
              className="px-3 lg:px-4 py-1.5 text-sm text-m-text-secondary hover:text-m-text-primary hover:bg-white/[0.04] rounded-full transition-all duration-snap border border-transparent"
            >
              Docs
            </a>
          </nav>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <WalletButton />

          {/* Mobile hamburger */}
          <button
            className="sm:hidden p-3 text-m-text-secondary hover:text-m-text-primary transition-colors -mr-1 min-h-[44px]"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle menu"
          >
            <div className="relative w-5 h-5 flex flex-col justify-center items-center">
              <span className={`block w-5 h-0.5 bg-current rounded-full transition-all duration-200 ${
                mobileOpen ? 'rotate-45 translate-y-0' : '-translate-y-1.5'
              }`} />
              <span className={`block w-5 h-0.5 bg-current rounded-full transition-all duration-200 ${
                mobileOpen ? 'opacity-0' : 'opacity-100'
              }`} />
              <span className={`block w-5 h-0.5 bg-current rounded-full transition-all duration-200 ${
                mobileOpen ? '-rotate-45 translate-y-0' : 'translate-y-1.5'
              }`} />
            </div>
          </button>
        </div>
      </div>

      {/* Backdrop overlay */}
      {mobileOpen && (
        <div
          className="sm:hidden fixed inset-0 top-16 bg-black/50 backdrop-blur-sm z-40 animate-fade-in"
          onClick={() => setMobileOpen(false)}
        />
      )}
      {/* Mobile menu dropdown */}
      {mobileOpen && (
        <div className="sm:hidden relative z-50 border-t border-white/[0.06] bg-white/[0.03] backdrop-blur-xl animate-menu-slide-down">
          <div className="px-4 py-3 space-y-1">
            {NAV_LINKS.map((link) => {
              const isActive = pathname === link.href || pathname.startsWith(link.href + '/');
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileOpen(false)}
                  className={`block px-4 py-2.5 text-sm rounded-xl transition-all duration-snap ${
                    isActive
                      ? 'text-m-text-primary bg-white/[0.06] border border-white/[0.1]'
                      : 'text-m-text-secondary hover:text-m-text-primary hover:bg-white/[0.04]'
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
              className="block px-4 py-2.5 text-sm text-m-text-secondary hover:text-m-text-primary hover:bg-white/[0.04] rounded-xl transition-all duration-snap"
            >
              Docs &nearr;
            </a>
          </div>
        </div>
      )}
    </nav>
  );
}
