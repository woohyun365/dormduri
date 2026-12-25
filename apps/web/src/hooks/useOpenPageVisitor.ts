'use client';

import { useCallback, useState } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { useAuthSession, useRestrictedBar } from '@/auth/hooks';
import { useUnreadNotifications } from './useUnreadNotifications';
import { isReconsentRefusal, isSignedOutRefusal } from '@/screens/account';
import type { ActivityViewer } from '@/screens/ui/nav';

/**
 * What the pages open to everyone know about their visitor. `ownReads` says what to do about the member's own values:
 * read them, wait for the session check, say it failed, or show none (signed out, or waiting for reconsent).
 */
export type OpenPageVisitor = {
  readonly viewer: ActivityViewer;
  readonly ownReads: 'read' | 'wait' | 'failed' | 'none';
  /** Takes a refused read of the member's own values that says who the visitor is; anything else is a failed read. */
  readonly refuse: (refusal: AccountRefusal) => boolean;
  readonly retrySession: () => void;
};

// The visitor of the service's open pages (the help center's home and FAQ, the notices). They never send anyone away: until the session
// check answers, and when it cannot, the login cookie the server saw decides which page shows (`mayBeSignedIn`), so a
// member's page does not start as a signed-out one. A member who owes a reconsent keeps the page without their own
// values; the writing page's own gate asks for the reconsent. A suspended or banned member reads their own inquiries in
// the restricted page's frame, also while they owe a reconsent, without the notifications the service does not answer.
export function useOpenPageVisitor(returnTo: string, mayBeSignedIn: boolean): OpenPageVisitor {
  const session = useAuthSession();
  const { status, reconsentRequired, retry } = session;
  const restricted = useRestrictedBar(session);
  const [refused, setRefused] = useState<'signedOut' | 'reconsent' | null>(null);

  const refuse = useCallback((refusal: AccountRefusal) => {
    if (isSignedOutRefusal(refusal)) setRefused('signedOut');
    else if (isReconsentRefusal(refusal)) setRefused('reconsent');
    else return false;
    return true;
  }, []);

  const unsettled = status === 'loading' || status === 'unavailable';
  const signedIn =
    refused !== 'signedOut' && (status === 'authenticated' || (unsettled && mayBeSignedIn));
  const ownReads =
    !signedIn || (reconsentRequired && !restricted) || refused === 'reconsent'
      ? 'none'
      : status === 'authenticated'
        ? 'read'
        : status === 'loading'
          ? 'wait'
          : 'failed';
  const unreadCount = useUnreadNotifications(ownReads === 'read' && !restricted);

  return {
    viewer: signedIn ? { signedIn: true, unreadCount, restricted } : { signedIn: false, returnTo },
    ownReads,
    refuse,
    retrySession: retry,
  };
}
