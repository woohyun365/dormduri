import type { Metadata } from 'next';
import { connection } from 'next/server';
import AccountArrivalPageClient from '@/auth/flows/account-arrival/AccountArrivalPageClient';
import { loadLegalRevisionNotices } from '@/legal/api/legal-document.server';

export const metadata: Metadata = { title: '계정' };

// How long the arrival screen waits for the revision notices, as the landing: past it the screen draws without the line.
const REVISION_NOTICES_TIMEOUT_MS = 500;

// The arrival screen's revision line reads the public reading API's announced versions per request, as the landing's
// (D-LU17): connection() keeps the page out of the build's static output, only an API answer draws the line and the
// read keeps no copy, since a kept copy can name a version already in force.
export default async function AccountPage() {
  await connection();
  const notices = await loadLegalRevisionNotices({
    timeoutMs: REVISION_NOTICES_TIMEOUT_MS,
    lastSuccess: 'none',
  });
  return (
    <AccountArrivalPageClient
      revisionNotices={notices.status === 'published' ? notices.data.notices : []}
    />
  );
}
