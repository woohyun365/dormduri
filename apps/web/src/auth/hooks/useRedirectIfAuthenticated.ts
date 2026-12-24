'use client';

import type { Route } from 'next';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AUTH_ARRIVAL_PATH, RECONSENT_PATH, RESTRICTED_PATH } from '@/screens/auth';
import { useAuthSession } from './useAuthSession';

// A signed-in member who opens login, the email finding, signup or password reset goes to the arrival screen, or to the
// reconsent screen while their session waits for reconsent (AU-R156), or to the restriction's page while the account is
// suspended or banned (AU-R164).
export function useRedirectIfAuthenticated() {
  const router = useRouter();
  const session = useAuthSession();

  useEffect(() => {
    if (session.status !== 'authenticated') return;
    if (session.restriction) router.replace(RESTRICTED_PATH as Route);
    else router.replace(session.reconsentRequired ? RECONSENT_PATH : AUTH_ARRIVAL_PATH);
  }, [router, session.status, session.reconsentRequired, session.restriction]);

  return {
    sessionStatus: session.status,
    cancelSessionCheck: session.cancel,
  };
}
