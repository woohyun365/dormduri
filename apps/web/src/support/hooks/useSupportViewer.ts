'use client';

import { useCallback, useState } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { useAuthSession } from '@/auth/hooks';
import { useUnreadNotifications } from '@/notifications/hooks/useNotificationFeed';
import { isReconsentRefusal, isSignedOutRefusal } from '@/screens/account';
import type { ActivityViewer } from '@/screens/ui/nav';

/**
 * What the pages open to everyone know about their visitor. `inquiries` says what to do about the member's own: read
 * them, wait for the session check, say it failed, or show none (signed out, or waiting for reconsent).
 */
export type SupportViewer = {
  readonly viewer: ActivityViewer;
  readonly inquiries: 'read' | 'wait' | 'failed' | 'none';
  /** Takes a refused read of the inquiries that says who the visitor is; anything else is a failed read. */
  readonly refuse: (refusal: AccountRefusal) => boolean;
  readonly retrySession: () => void;
};

// The visitor of the help center's open pages (the home and the FAQ). They never send anyone away: until the session
// check answers, and when it cannot, the login cookie the server saw decides which page shows (`mayBeSignedIn`), so a
// member's page does not start as a signed-out one. A member who owes a reconsent keeps the page without the inquiries;
// the writing page's own gate asks for the reconsent.
export function useSupportViewer(returnTo: string, mayBeSignedIn: boolean): SupportViewer {
  const { status, reconsentRequired, retry } = useAuthSession();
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
  const inquiries =
    !signedIn || reconsentRequired || refused === 'reconsent'
      ? 'none'
      : status === 'authenticated'
        ? 'read'
        : status === 'loading'
          ? 'wait'
          : 'failed';
  const unreadCount = useUnreadNotifications(inquiries === 'read');

  return {
    viewer: signedIn ? { signedIn: true, unreadCount } : { signedIn: false, returnTo },
    inquiries,
    refuse,
    retrySession: retry,
  };
}
