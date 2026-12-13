'use client';

import { useSearchParams } from 'next/navigation';
import { normalizeLoginRedirectTarget } from '@/screens/auth/login';

export function useLoginRedirectTarget(): string {
  const searchParams = useSearchParams();
  return normalizeLoginRedirectTarget(searchParams.get('next'));
}
