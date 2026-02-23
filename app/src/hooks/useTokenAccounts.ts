'use client';

import { useState, useEffect, useCallback } from 'react';
import { PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, NATIVE_MINT, AccountLayout, MintLayout, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import BN from 'bn.js';
import { useInterval } from './useInterval';
import { TOKEN_POLL_MS } from '@/lib/constants';

/** Reserve 0.01 SOL for rent/fees when showing SOL balance */
const SOL_FEE_RESERVE = 0.01 * LAMPORTS_PER_SOL;

interface TokenAccountsResult {
  balanceX: BN | null;
  balanceY: BN | null;
  tokenAccountX: PublicKey | null;
  tokenAccountY: PublicKey | null;
  decimalsX: number;
  decimalsY: number;
  /** True when either token is native SOL (needs wrap/unwrap handling) */
  isNativeSolX: boolean;
  isNativeSolY: boolean;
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
    decimalsX: 9,
    decimalsY: 9,
    isNativeSolX: false,
    isNativeSolY: false,
    loading: true,
  });

  const refresh = useCallback(async () => {
    if (!publicKey || !mintX || !mintY) {
      setResult({
        balanceX: null,
        balanceY: null,
        tokenAccountX: null,
        tokenAccountY: null,
        decimalsX: 9,
        decimalsY: 9,
        isNativeSolX: false,
        isNativeSolY: false,
        loading: false,
      });
      return;
    }

    const isNativeSolX = mintX.equals(NATIVE_MINT);
    const isNativeSolY = mintY.equals(NATIVE_MINT);

    try {
      // Fetch SPL token accounts + Token-2022 accounts
      const TOKEN_2022_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
      const [splAccounts, t22Accounts] = await Promise.all([
        connection.getTokenAccountsByOwner(publicKey, { programId: TOKEN_PROGRAM_ID }),
        connection.getTokenAccountsByOwner(publicKey, { programId: TOKEN_2022_ID }),
      ]);
      const accounts = {
        value: [...splAccounts.value, ...t22Accounts.value],
      };

      let balanceX: BN | null = null;
      let balanceY: BN | null = null;
      let tokenAccountX: PublicKey | null = null;
      let tokenAccountY: PublicKey | null = null;

      for (const { pubkey, account } of accounts.value) {
        try {
          if (account.data.length < 165) continue; // skip malformed accounts
          const parsed = AccountLayout.decode(account.data.slice(0, 165));
          const mint = new PublicKey(parsed.mint);
          // parsed.amount is bigint in spl-token v0.4+
          const amount = new BN(String(parsed.amount));

          if (mint.equals(mintX)) {
            balanceX = amount;
            tokenAccountX = pubkey;
          } else if (mint.equals(mintY)) {
            balanceY = amount;
            tokenAccountY = pubkey;
          }
        } catch {
          // Skip accounts that fail to decode (e.g., unusual Token-2022 extensions)
          continue;
        }
      }

      // Handle native SOL: show native balance and derive the ATA for WSOL
      if (isNativeSolX) {
        const nativeLamports = await connection.getBalance(publicKey);
        const usable = Math.max(0, nativeLamports - SOL_FEE_RESERVE);
        balanceX = new BN(usable);
        // Use the associated token address for WSOL (will be created at tx time)
        tokenAccountX = getAssociatedTokenAddressSync(NATIVE_MINT, publicKey);
      }
      if (isNativeSolY) {
        const nativeLamports = await connection.getBalance(publicKey);
        const usable = Math.max(0, nativeLamports - SOL_FEE_RESERVE);
        balanceY = new BN(usable);
        tokenAccountY = getAssociatedTokenAddressSync(NATIVE_MINT, publicKey);
      }

      // Fetch mint decimals
      let decimalsX = 9;
      let decimalsY = 9;
      if (isNativeSolX) {
        decimalsX = 9;
      }
      if (isNativeSolY) {
        decimalsY = 9;
      }
      try {
        const [mintXInfo, mintYInfo] = await Promise.all([
          isNativeSolX ? Promise.resolve(null) : connection.getAccountInfo(mintX),
          isNativeSolY ? Promise.resolve(null) : connection.getAccountInfo(mintY),
        ]);
        if (mintXInfo) decimalsX = MintLayout.decode(mintXInfo.data.slice(0, 82)).decimals;
        if (mintYInfo) decimalsY = MintLayout.decode(mintYInfo.data.slice(0, 82)).decimals;
      } catch {
        // keep defaults
      }

      setResult({ balanceX, balanceY, tokenAccountX, tokenAccountY, decimalsX, decimalsY, isNativeSolX, isNativeSolY, loading: false });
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
