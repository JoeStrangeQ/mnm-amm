'use client';

import { ReactNode } from 'react';
import { WalletProvider } from '@/providers/WalletProvider';
import { MnmProvider } from '@/providers/MnmProvider';
import { Navbar } from '@/components/layout/Navbar';

export default function ClientProviders({ children }: { children: ReactNode }) {
  return (
    <WalletProvider>
      <MnmProvider>
        <Navbar />
        {children}
      </MnmProvider>
    </WalletProvider>
  );
}
