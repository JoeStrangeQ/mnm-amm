'use client';

import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, AccountLayout } from '@solana/spl-token';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import BN from 'bn.js';
import { useInterval } from './useInterval';
import { TOKEN_POLL_MS } from '@/lib/constants';

interface TokenAccountsResult {
  balanceX: BN | null;
  balanceY: BN | null;
  tokenAccountX: PublicKey | null;
  tokenAccountY: PublicKey | null;
  loading: boolean;
}

export function useTokenAccounts(
  mintX?: PublicKey,
  mintY?: PublicKey
): TokenAccountsResult {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [result, setResult] = useState<TokenAccountsResult>({
    balanceX: null,
    balanceY: null,
    tokenAccountX: null,
    tokenAccountY: null,
    loading: true,
  });

  const refresh = useCallback(async () => {
    if (!publicKey || !mintX || !mintY) {
      setResult({
        balanceX: null,
        balanceY: null,
        tokenAccountX: null,
        tokenAccountY: null,
        loading: false,
      });
      return;
    }

    try {
      const accounts = await connection.getTokenAccountsByOwner(publicKey, {
        programId: TOKEN_PROGRAM_ID,
      });

      let balanceX: BN | null = null;
      let balanceY: BN | null = null;
      let tokenAccountX: PublicKey | null = null;
      let tokenAccountY: PublicKey | null = null;

      for (const { pubkey, account } of accounts.value) {
        const parsed = AccountLayout.decode(account.data);
        const mint = new PublicKey(parsed.mint);
        const amount = new BN(parsed.amount.toString());

        if (mint.equals(mintX)) {
          balanceX = amount;
          tokenAccountX = pubkey;
        } else if (mint.equals(mintY)) {
          balanceY = amount;
          tokenAccountY = pubkey;
        }
      }

      setResult({ balanceX, balanceY, tokenAccountX, tokenAccountY, loading: false });
    } catch {
      setResult((r) => ({ ...r, loading: false }));
    }
  }, [connection, publicKey, mintX?.toBase58(), mintY?.toBase58()]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useInterval(refresh, publicKey ? TOKEN_POLL_MS : null);

  return result;
}
