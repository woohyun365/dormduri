'use client';

import type { LegalRevisionNotice } from '@repo/legal-contract';
import type { NoticeSeverity } from '@repo/shared/notices';
import { useCallback, useState } from 'react';
import { NoticesScreen, toNoticePage, type MoreRead } from '@/screens/notices';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { useOpenPageVisitor } from '@/hooks/useOpenPageVisitor';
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
  const { viewer } = useOpenPageVisitor(servicePaths.notices, mayBeSignedIn);
  // The list keeps the kind it was read for: the list before stays while another kind is read.
  const read = useCallback(
    async (signal: AbortSignal) => {
      const answer = await noticesApi.list({ severity }, signal);
      return answer.ok ? { ...answer, data: { ...answer.data, severity } } : answer;
    },
    [severity],
  );
  const { state, stale, retry, change } = usePageRead(read);
  const [moreRead, setMoreRead] = useState<{ of: typeof severity; at: MoreRead }>({
    of: severity,
    at: 'idle',
  });
  const more = moreRead.of === severity ? moreRead.at : 'idle';

  async function handleMore() {
    const cursor = state.status === 'ready' && !stale ? state.value.pageInfo.nextCursor : null;
    if (cursor === null) return;
    // What this kind's next page came to; another kind chosen meanwhile has a next page of its own.
    const setMore = (at: MoreRead) =>
      setMoreRead((current) => (current.of === severity ? { of: severity, at } : current));
    setMoreRead({ of: severity, at: 'pending' });
    const answer = await noticesApi.list({ severity, cursor }).catch(() => null);
    if (!answer?.ok) {
      setMore('failed');
      return;
    }
    const { items, pageInfo } = answer.data;
    // A notice published since the first page moves the pages on, so one already listed can come again.
    change((listed) => {
      const ids = new Set(listed.items.map(({ id }) => id));
      return {
        ...listed,
        items: [...listed.items, ...items.filter(({ id }) => !ids.has(id))],
        pageInfo,
      };
    });
    setMore('idle');
  }

  return (
    <NoticesScreen
      viewer={viewer}
      severity={severity}
      listed={state.status === 'ready' ? state.value.severity : severity}
      changing={stale}
      notices={readAs(state, (answer) => toNoticePage(answer, new Date()))}
      more={more}
      onMore={() => void handleMore()}
      onRetry={retry}
      revisionNotices={revisionNotices}
    />
  );
}
