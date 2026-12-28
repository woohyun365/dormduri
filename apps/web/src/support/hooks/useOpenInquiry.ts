'use client';

import { useCallback, useState } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { useNotificationSignals } from '@/hooks/useNotificationSignals';
import { useWideWindow } from '@/hooks/useWideWindow';
import { inquiryNews, type InquiryAnnouncement } from '@/screens/support';
import { seenInquiry } from '@/notifications/model/seenTargets';
import { supportApi } from '../api/supportApi';
import { inquiriesKeep, inquiryKeep } from '../keptReads';
import { useOpenRead } from './useOpenRead';

// One inquiry and, on a wide window, the member's inquiries beside it, kept as the service has them while the page is
// open: read again when a notification names the inquiry and when some may have been missed (useNotificationSignals).
export function useOpenInquiry(
  id: string,
  {
    signedIn,
    restricted,
    onRefused,
  }: { signedIn: boolean; restricted: boolean; onRefused: (refusal: AccountRefusal) => boolean },
) {
  const beside = useWideWindow() && !restricted;
  const [announcement, setAnnouncement] = useState<InquiryAnnouncement>();
  const read = useCallback((signal: AbortSignal) => supportApi.inquiry(id, signal), [id]);
  const inquiry = useOpenRead(read, {
    keep: inquiryKeep(id),
    when: signedIn,
    onRefused,
    onReread: (before, now) => {
      const news = inquiryNews(before, now);
      if (!news) return;
      setAnnouncement((last) => ({
        id: (last?.id ?? 0) + 1,
        text: news.text,
        answerIds: [...(last?.answerIds ?? []), ...news.answerIds],
      }));
    },
  });
  const list = useOpenRead(supportApi.inquiries, {
    keep: inquiriesKeep,
    when: signedIn && beside,
  });

  function refreshList() {
    if (beside) void list.refresh();
  }
  /** After a follow-up: no notification tells a suspended or banned member of an answer that came before it. */
  function refreshAfterReply() {
    if (restricted) void inquiry.refresh();
    refreshList();
  }
  const { state, unchecked } = inquiry;
  const seen = state.status === 'ready' && !unchecked ? seenInquiry(state.value) : null;
  const unreadCount = useNotificationSignals(
    { signedIn, restricted, seen },
    {
      onArrival: (arrived) => {
        // A kind of a later version says nothing of what it is about: it may be this inquiry.
        const target = 'target' in arrived ? arrived.target : null;
        if (target && target.type !== 'SUPPORT_TICKET') return;
        if (!target || target.id === id) void inquiry.refresh();
        refreshList();
      },
      onStale: () => {
        void inquiry.refresh();
        refreshList();
      },
    },
  );

  return {
    inquiry,
    list: beside ? list.state : undefined,
    refreshAfterReply,
    unreadCount,
    announcement,
  };
}
