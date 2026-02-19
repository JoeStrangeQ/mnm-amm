'use client';

import { ReactNode } from 'react';
import { WalletProvider } from '@/providers/WalletProvider';
import { MnmProvider } from '@/providers/MnmProvider';
import { Navbar } from '@/components/layout/Navbar';
import { ErrorReporter } from '@/components/ErrorReporter';

export default function ClientProviders({ children }: { children: ReactNode }) {
  return (
    <ErrorReporter>
      <WalletProvider>
        <MnmProvider>
          <Navbar />
          {children}
        </MnmProvider>
      </WalletProvider>
    </ErrorReporter>
  );
}
