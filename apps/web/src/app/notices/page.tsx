import type { Metadata } from 'next';
import { connection } from 'next/server';
import { loadLegalRevisionNotices } from '@/legal/api/legal-document.server';
import NoticesPageClient from '@/notices/NoticesPageClient';
import { readSeverity } from '@/screens/notices';
import { mayBeSignedIn } from '@/support/server/mayBeSignedIn';

export const metadata: Metadata = {
  title: '공지사항',
  description: '돔두리 운영 소식과 점검 일정',
};

// How long the list waits for the revision notices, as the arrival screen: past it the page draws without the line.
const REVISION_NOTICES_TIMEOUT_MS = 500;

// The list's revision line reads the public reading API's announced versions per request, as the arrival screen's does
// (app/account/page.tsx): only an API answer draws the line and the read keeps no copy, since a kept copy can name a
// version already in force. Another kind in the address is another list, so the controller starts anew.
export default async function NoticesPage({
  searchParams,
}: {
  searchParams: Promise<{ severity?: string | string[] }>;
}) {
  await connection();
  const [notices, query, maybeMember] = await Promise.all([
    loadLegalRevisionNotices({ timeoutMs: REVISION_NOTICES_TIMEOUT_MS, lastSuccess: 'none' }),
    searchParams,
    mayBeSignedIn(),
  ]);
  const severity = readSeverity(query.severity);
  return (
    <NoticesPageClient
      key={severity}
      severity={severity}
      mayBeSignedIn={maybeMember}
      revisionNotices={notices.status === 'published' ? notices.data.notices : []}
    />
  );
}
