'use client';

import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { Button } from '@/components/ui/Button';
import { formatAddress } from '@/lib/format';

export function WalletButton() {
  const { publicKey, disconnect, connecting } = useWallet();
  const { setVisible } = useWalletModal();

  if (publicKey) {
    return (
      <Button variant="secondary" size="sm" onClick={() => disconnect()}>
        <span className="w-2 h-2 rounded-full bg-m-accent-hot inline-block" />
        {formatAddress(publicKey.toBase58())}
      </Button>
    );
  }

  return (
    <Button
      variant="primary"
      size="sm"
      loading={connecting}
      onClick={() => setVisible(true)}
    >
      Connect Wallet
    </Button>
  );
}
