'use client';

import { useCallback } from 'react';
import { NoticeDetailScreen, toNoticeDetail, toNoticePage } from '@/screens/notices';
import { noticePath } from '@/screens/ui/model/servicePaths';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { useOpenPageVisitor } from '@/hooks/useOpenPageVisitor';
import { useWideWindow } from '@/hooks/useWideWindow';
import { noticesApi } from './api/noticesApi';
import { noticeKeep, noticesKeep, readNotices } from './noticeReads';

const firstPage = (signal: AbortSignal) => readNotices(null, signal);
/** An address no notice has: over, taken down, never there, or not an id at all. */
const missing = new Set([400, 404]);

/** One notice's controller (/notices/[noticeId]), with the list beside it in a wide window. */
export default function NoticeDetailPageClient({
  id,
  mayBeSignedIn,
}: {
  id: string;
  mayBeSignedIn: boolean;
}) {
  const { viewer } = useOpenPageVisitor(noticePath(id), mayBeSignedIn);
  const read = useCallback((signal: AbortSignal) => noticesApi.notice(id, signal), [id]);
  const { state, retry } = usePageRead(read, { keep: noticeKeep(id) });
  const wide = useWideWindow('2xl');
  const list = usePageRead(firstPage, { keep: noticesKeep(null), when: wide });
  return (
    <NoticeDetailScreen
      viewer={viewer}
      notice={
        state.status === 'unavailable' && missing.has(state.refusal?.status ?? 0)
          ? { status: 'missing' }
          : readAs(state, ({ notice }) => toNoticeDetail(notice, new Date()))
      }
      list={wide ? readAs(list.state, (answer) => toNoticePage(answer, new Date())) : undefined}
      onRetry={retry}
    />
  );
}
