'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { isReconsentRefusal, isRestrictedRefusal, isSignedOutRefusal } from '@/screens/account';
import { loginPathFor, reconsentPathFor, RESTRICTED_PATH } from '@/screens/auth';

/**
 * Sends a refused member away: an ended session to the login, one whose account was suspended or banned to the
 * restriction's page, one the reconsent gate stopped to its screen.
 */
export function useSendAway(path: string) {
  const { replace } = useRouter();
  /** Whether the refusal sent the member to another page. */
  return useCallback(
    (refusal: AccountRefusal) => {
      if (isSignedOutRefusal(refusal)) replace(loginPathFor(path) as Route);
      else if (isRestrictedRefusal(refusal)) replace(RESTRICTED_PATH as Route);
      else if (isReconsentRefusal(refusal)) replace(reconsentPathFor(path) as Route);
      else return false;
      return true;
    },
    [replace, path],
  );
}
