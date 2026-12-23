import type { ReactNode } from 'react';
import type { useSignedInPage } from '@/auth/hooks';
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
