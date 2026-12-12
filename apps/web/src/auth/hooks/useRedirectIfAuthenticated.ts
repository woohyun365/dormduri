'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { useAuthSession } from './useAuthSession';

export function useRedirectIfAuthenticated() {
  const router = useRouter();
  const session = useAuthSession();

  useEffect(() => {
    if (session.status === 'authenticated') {
      router.replace(AUTH_ARRIVAL_PATH);
    }
  }, [router, session.status]);

  return {
    isReadyToRender: session.status === 'unauthenticated' || session.status === 'unavailable',
    sessionStatus: session.status,
    retrySession: session.retry,
    cancelSessionCheck: session.cancel,
  };
}
