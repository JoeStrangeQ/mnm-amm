'use client';

import dynamic from 'next/dynamic';
import { ReactNode } from 'react';

const ClientProviders = dynamic(() => import('./ClientProviders'), {
  ssr: false,
  loading: () => (
    <div className="min-h-screen bg-m-void flex items-center justify-center">
      <div className="w-6 h-6 border-2 border-m-accent border-t-transparent rounded-full animate-spin" />
    </div>
  ),
});

export default function DynamicProviders({ children }: { children: ReactNode }) {
  return <ClientProviders>{children}</ClientProviders>;
}
