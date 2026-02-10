import type { Metadata } from 'next';
import { Inter, JetBrains_Mono, Outfit } from 'next/font/google';
import './globals.css';
import { WalletProvider } from '@/providers/WalletProvider';
import { MnmProvider } from '@/providers/MnmProvider';
import { Badge } from '@/components/ui/Badge';
import { IS_MAINNET } from '@/lib/constants';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-body',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
});

const outfit = Outfit({
  subsets: ['latin'],
  variable: '--font-heading',
});

export const metadata: Metadata = {
  title: 'MnM Preflight',
  description: 'MnM AMM Pre-mainnet Readiness Dashboard',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body
        className={`${inter.variable} ${jetbrainsMono.variable} ${outfit.variable} font-sans bg-m-void text-m-text-primary min-h-screen`}
      >
        <WalletProvider>
          <MnmProvider>
            <header className="sticky top-0 z-50 bg-m-void/80 backdrop-blur-md border-b border-white/[0.06]">
              <div className="max-w-5xl mx-auto px-4 h-14 flex items-center gap-3">
                <h1 className="text-sm font-heading font-semibold text-m-text-primary tracking-wide">
                  MnM Preflight Command Center
                </h1>
                <Badge variant={IS_MAINNET ? 'success' : 'info'} size="sm" dot>
                  {IS_MAINNET ? 'Mainnet' : 'Devnet'}
                </Badge>
              </div>
            </header>
            <main className="max-w-5xl mx-auto px-4 py-6">{children}</main>
          </MnmProvider>
        </WalletProvider>
      </body>
    </html>
  );
}
