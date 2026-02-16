'use client';

import { useMemo, useState, useEffect, ReactNode } from 'react';
import {
  ConnectionProvider,
  WalletProvider as SolanaWalletProvider,
} from '@solana/wallet-adapter-react';
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui';
import { RPC_URL } from '@/lib/constants';

import '@solana/wallet-adapter-react-ui/styles.css';

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<any[]>([]);

  // Dynamically import wallet adapters to avoid SSR issues with PublicKey
  useEffect(() => {
    import('@solana/wallet-adapter-phantom').then(({ PhantomWalletAdapter }) => {
      setWallets([new PhantomWalletAdapter()]);
    });
  }, []);

  return (
    <ConnectionProvider endpoint={RPC_URL}>
      <SolanaWalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </SolanaWalletProvider>
    </ConnectionProvider>
  );
}
