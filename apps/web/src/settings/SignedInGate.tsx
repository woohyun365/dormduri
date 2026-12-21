'use client';

import type { ReactNode } from 'react';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { SessionRecoveryScreen } from '@/screens/auth/session-recovery';

/** What the signed-in page gate decided: the page, the recovery screen, or nothing while the member is sent away. */
export function GatedPage({
  page,
  children,
}: {
  page: ReturnType<typeof useSignedInPage>;
  children: ReactNode;
}) {
  if (page.view === 'none') return null;
  if (page.view === 'recovery') {
    return <SessionRecoveryScreen check={page.recovery} onRetry={page.retry} />;
  }
  return children;
}

/** The gate alone, for a signed-in page that reads nothing about the member. */
export default function SignedInGate({ path, children }: { path: string; children: ReactNode }) {
  const page = useSignedInPage(useAuthSession(), { path });
  return <GatedPage page={page}>{children}</GatedPage>;
}
