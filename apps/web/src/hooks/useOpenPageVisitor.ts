'use client';

import { useAuthSession, useRestrictedBar } from '@/auth/hooks';
import type { ActivityViewer } from '@/screens/ui/nav';
import { useUnreadNotifications } from './useUnreadNotifications';

/** What the pages open to everyone know about their visitor. */
export type OpenPageVisitor = {
  readonly viewer: ActivityViewer;
  /** A member the service answers nothing of their own until they reconsent. */
  readonly owesReconsent: boolean;
};

// The visitor of the service's open pages (the help center and its questions, the notices). They read nothing of the
// member's own but the unread count, and never send anyone away: until the session check answers the login cookie the
// server saw decides which page shows (`mayBeSignedIn`), so a member's page does not start as a signed-out one. A member
// who owes a reconsent keeps the page; the writing page's own gate asks for the reconsent. A suspended or banned member
// has the restricted page's frame, also while they owe a reconsent, without the notifications the service does not answer.
export function useOpenPageVisitor(returnTo: string, mayBeSignedIn: boolean): OpenPageVisitor {
  const session = useAuthSession();
  const { status, reconsentRequired } = session;
  const restricted = useRestrictedBar(session);
  const signedIn = status === 'authenticated' || (status === 'loading' && mayBeSignedIn);
  const owesReconsent = signedIn && reconsentRequired && !restricted;
  const unreadCount = useUnreadNotifications(
    status === 'authenticated' && !owesReconsent && !restricted,
  );

  return {
    viewer: signedIn ? { signedIn: true, unreadCount, restricted } : { signedIn: false, returnTo },
    owesReconsent,
  };
}
