'use client';

import {
  createContext,
  useMemo,
  ReactNode,
} from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { Keypair, Transaction, VersionedTransaction } from '@solana/web3.js';
import { AnchorProvider } from '@coral-xyz/anchor';
import { PublicKey } from '@solana/web3.js';
import { MnmClient } from '@sdk/client';
import { PROGRAM_ID_STR } from '@/lib/constants';

export const MnmContext = createContext<MnmClient | null>(null);

const dummyKeypair = Keypair.generate();
const dummyWallet = {
  publicKey: dummyKeypair.publicKey,
  signTransaction: async <T extends Transaction | VersionedTransaction>(
    tx: T
  ): Promise<T> => {
    throw new Error('Wallet not connected');
  },
  signAllTransactions: async <T extends Transaction | VersionedTransaction>(
    txs: T[]
  ): Promise<T[]> => {
    throw new Error('Wallet not connected');
  },
};

export function MnmProvider({ children }: { children: ReactNode }) {
  const { connection } = useConnection();
  const wallet = useWallet();

  const client = useMemo(() => {
    const anchorWallet =
      wallet.publicKey && wallet.signTransaction
        ? {
            publicKey: wallet.publicKey,
            signTransaction: wallet.signTransaction as <
              T extends Transaction | VersionedTransaction,
            >(
              tx: T
            ) => Promise<T>,
            signAllTransactions: wallet.signAllTransactions as <
              T extends Transaction | VersionedTransaction,
            >(
              txs: T[]
            ) => Promise<T[]>,
          }
        : dummyWallet;

    const provider = new AnchorProvider(connection, anchorWallet as any, {
      commitment: 'confirmed',
    });

    return new MnmClient(provider, new PublicKey(PROGRAM_ID_STR));
  }, [connection, wallet.publicKey, wallet.signTransaction, wallet.signAllTransactions]);

  return (
    <MnmContext.Provider value={client}>
      {children}
    </MnmContext.Provider>
  );
}
