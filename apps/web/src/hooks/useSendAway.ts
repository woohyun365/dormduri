'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { isReconsentRefusal, isRestrictedRefusal, isSignedOutRefusal } from '@/screens/account';
import { loginPathFor, reconsentPathFor, RESTRICTED_PATH } from '@/screens/auth';
import { afterWindowReturn } from '@/screens/ui/overlay';

/**
 * Sends a refused member away: an ended session to the login, one whose account was suspended or banned to the
 * restriction's page, one the reconsent gate stopped to its screen. The refusal may take the last values off the page, and an
 * open list with them, so the member leaves once the page was drawn without it and its history entry went
 * (`afterWindowReturn`).
 */
export function useSendAway(path: string) {
  const { replace } = useRouter();
  const [leave, setLeave] = useState<{ readonly to: string } | null>(null);
  useEffect(() => {
    if (leave) return afterWindowReturn(() => replace(leave.to as Route));
  }, [leave, replace]);
  /** Whether the refusal sent the member to another page. */
  return useCallback(
    (refusal: AccountRefusal) => {
      if (isSignedOutRefusal(refusal)) setLeave({ to: loginPathFor(path) });
      else if (isRestrictedRefusal(refusal)) setLeave({ to: RESTRICTED_PATH });
      else if (isReconsentRefusal(refusal)) setLeave({ to: reconsentPathFor(path) });
      else return false;
      return true;
    },
    [path],
  );
}
