import type { ReactNode } from 'react';
import type { useSignedInPage } from '@/auth/hooks';

/** What the signed-in page gate decided: the page, or nothing while the member is sent away. */
export function GatedPage({
  page,
  children,
}: {
  page: ReturnType<typeof useSignedInPage>;
  children: ReactNode;
}) {
  return page.view === 'none' ? null : children;
}
