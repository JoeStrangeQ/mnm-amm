'use client';

import { useContext } from 'react';
import { MnmContext } from '@/providers/MnmProvider';
import type { MnmClient } from '@sdk/client';

export function useMnm(): MnmClient {
  const client = useContext(MnmContext);
  if (!client) {
    throw new Error('useMnm must be used within MnmProvider');
  }
  return client;
}
