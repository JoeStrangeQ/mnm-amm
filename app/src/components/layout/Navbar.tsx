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
  { href: '/preflight', label: 'Preflight' },
];

const DOCS_URL = 'https://docs.mnm.ag';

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
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2 hover:opacity-80 transition-opacity"
          >
            <Image src="/logo.png" alt="MnM" width={28} height={28} className="rounded-sm" />
            <span className="text-xl font-heading font-bold gradient-text">MnM</span>
          </Link>
          {!IS_MAINNET && (
            <span className="text-xs text-m-text-tertiary bg-m-surface-raised rounded-full px-2.5 py-0.5 border border-m-border">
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
                      ? 'text-m-text-primary bg-m-surface-raised'
                      : 'text-m-text-secondary hover:text-m-text-primary hover:bg-m-surface-raised'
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
              className="px-3 py-1.5 text-sm text-m-text-secondary hover:text-m-text-primary hover:bg-m-surface-raised rounded-lg transition-all duration-snap"
            >
              Docs
            </a>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <WalletButton />

          {/* Mobile hamburger */}
          <button
            className="sm:hidden p-2 text-m-text-secondary hover:text-m-text-primary transition-colors"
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
        <div className="sm:hidden relative z-50 border-t border-m-border bg-m-surface/95 backdrop-blur-md animate-menu-slide-down">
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
                      ? 'text-m-text-primary bg-m-surface-raised border-l-2 border-m-accent pl-4'
                      : 'text-m-text-secondary hover:text-m-text-primary hover:bg-m-surface-raised'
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
              className="block px-3 py-2.5 text-sm text-m-text-secondary hover:text-m-text-primary hover:bg-m-surface-raised rounded-lg transition-all duration-snap"
            >
              Docs &nearr;
            </a>
          </div>
        </div>
      )}
    </nav>
  );
}
