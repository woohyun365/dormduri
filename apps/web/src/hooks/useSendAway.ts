'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { isReconsentRefusal, isSignedOutRefusal } from '@/screens/account';
import { loginPathFor, reconsentPathFor } from '@/screens/auth';

/** Sends a refused member away: an ended session to the login, one the reconsent gate stopped to its screen. */
export function useSendAway(path: string) {
  const { replace } = useRouter();
  /** Whether the refusal sent the member to another page. */
  return useCallback(
    (refusal: AccountRefusal) => {
      if (isSignedOutRefusal(refusal)) replace(loginPathFor(path) as Route);
      else if (isReconsentRefusal(refusal)) replace(reconsentPathFor(path) as Route);
      else return false;
      return true;
    },
    [replace, path],
  );
}
