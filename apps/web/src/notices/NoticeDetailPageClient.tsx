'use client';

import { useCallback } from 'react';
import { NoticeDetailScreen, toNoticeDetail, toNoticePage } from '@/screens/notices';
import { noticePath } from '@/screens/ui/model/servicePaths';
import { readAs } from '@/settings/hooks/useMember';
import { useSupportRead } from '@/support/hooks/useSupportRead';
import { useSupportViewer } from '@/support/hooks/useSupportViewer';
import { useWideWindow } from '@/support/hooks/useWideWindow';
import { noticesApi } from './api/noticesApi';

const firstPage = (signal: AbortSignal) => noticesApi.list({}, signal);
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
  const { viewer } = useSupportViewer(noticePath(id), mayBeSignedIn);
  const read = useCallback((signal: AbortSignal) => noticesApi.notice(id, signal), [id]);
  const { state, retry } = useSupportRead(read);
  const wide = useWideWindow();
  const list = useSupportRead(firstPage, { when: wide });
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
