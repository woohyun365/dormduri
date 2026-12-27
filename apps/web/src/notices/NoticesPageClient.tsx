'use client';

import type { LegalRevisionNotice } from '@repo/legal-contract';
import type { NoticeSeverity } from '@repo/shared/notices';
import { useCallback, useState } from 'react';
import { NoticesScreen, toNoticePage, type MoreRead } from '@/screens/notices';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { useOpenPageVisitor } from '@/hooks/useOpenPageVisitor';
import { noticesApi } from './api/noticesApi';
import { noticesKeep, readNotices } from './noticeReads';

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
  const read = useCallback((signal: AbortSignal) => readNotices(severity, signal), [severity]);
  const { state, stale, retry, extend, latest } = usePageRead(read, {
    keep: noticesKeep(severity),
  });
  const [moreRead, setMoreRead] = useState<{ of: typeof severity; at: MoreRead }>({
    of: severity,
    at: 'idle',
  });
  const more = moreRead.of === severity ? moreRead.at : 'idle';

  async function handleMore() {
    if (state.status !== 'ready' || stale) return;
    // What this kind's next page came to; another kind chosen meanwhile has a next page of its own.
    const setMore = (at: MoreRead) =>
      setMoreRead((current) => (current.of === severity ? { of: severity, at } : current));
    setMoreRead({ of: severity, at: 'pending' });
    const own = await latest();
    if (!own) return setMore('failed');
    const cursor = own.pageInfo.nextCursor;
    if (cursor === null) return setMore('idle');
    const answer = await noticesApi.list({ severity, cursor }).catch(() => null);
    if (!answer?.ok) {
      setMore('failed');
      return;
    }
    const { items, pageInfo } = answer.data;
    // A notice published since the first page moves the pages on, so one already listed can come again.
    extend((listed) => {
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
      onRetry={() => {
        setMoreRead((current) => (current.at === 'failed' ? { ...current, at: 'idle' } : current));
        retry();
      }}
      revisionNotices={revisionNotices}
    />
  );
}
