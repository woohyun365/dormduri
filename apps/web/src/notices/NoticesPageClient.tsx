'use client';

import type { LegalRevisionNotice } from '@repo/legal-contract';
import type { NoticeSeverity } from '@repo/shared/notices';
import { useCallback, useState } from 'react';
import { NoticesScreen, toNoticePage, type MoreRead } from '@/screens/notices';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { readAs } from '@/settings/hooks/useMember';
import { useSupportRead } from '@/support/hooks/useSupportRead';
import { useSupportViewer } from '@/support/hooks/useSupportViewer';
import { noticesApi } from './api/noticesApi';

/** The notice list's controller (/notices): the kind of the address, twenty at a time, the next ones under the list. */
export default function NoticesPageClient({
  severity,
  mayBeSignedIn,
  revisionNotices,
}: {
  severity: NoticeSeverity | null;
  mayBeSignedIn: boolean;
  revisionNotices?: readonly LegalRevisionNotice[];
}) {
  const { viewer } = useSupportViewer(servicePaths.notices, mayBeSignedIn);
  const read = useCallback(
    (signal: AbortSignal) => noticesApi.list({ severity }, signal),
    [severity],
  );
  const { state, retry, change } = useSupportRead(read);
  const [more, setMore] = useState<MoreRead>('idle');

  async function handleMore() {
    const cursor = state.status === 'ready' ? state.value.pageInfo.nextCursor : null;
    if (cursor === null) return;
    setMore('pending');
    const answer = await noticesApi.list({ severity, cursor }).catch(() => null);
    if (!answer?.ok) {
      setMore('failed');
      return;
    }
    const { items, pageInfo } = answer.data;
    // A notice published since the first page moves the pages on, so one already listed can come again.
    change((listed) => {
      const ids = new Set(listed.items.map(({ id }) => id));
      return { items: [...listed.items, ...items.filter(({ id }) => !ids.has(id))], pageInfo };
    });
    setMore('idle');
  }

  return (
    <NoticesScreen
      viewer={viewer}
      severity={severity}
      notices={readAs(state, (answer) => toNoticePage(answer, new Date()))}
      more={more}
      onMore={() => void handleMore()}
      onRetry={retry}
      revisionNotices={revisionNotices}
    />
  );
}
