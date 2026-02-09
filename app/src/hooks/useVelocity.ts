'use client';

import { useContext } from 'react';
import { VelocityContext } from '@/providers/VelocityProvider';
import type { VelocityClient } from '@sdk/client';

export function useVelocity(): VelocityClient {
  const client = useContext(VelocityContext);
  if (!client) {
    throw new Error('useVelocity must be used within VelocityProvider');
  }
  return client;
}
