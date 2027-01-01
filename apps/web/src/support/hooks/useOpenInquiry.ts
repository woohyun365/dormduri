'use client';

import { use, useCallback, useEffect, useState } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { useNotificationSignals } from '@/hooks/useNotificationSignals';
import { inquiryNews, type InquiryAnnouncement } from '@/screens/support';
import { seenInquiry } from '@/hooks/seenTargets';
import { supportApi } from '../api/supportApi';
import { InquiryList } from '../inquiryList';
import { inquiryKeep } from '../keptReads';
import { useOpenRead } from './useOpenRead';

// One inquiry, kept as the service has it while the page is open: read again when a notification names it and when some may
// have been missed (useNotificationSignals). The list around it (InquiriesPageClient) hears what was read last, for the row
// of this inquiry, and reads itself again after a follow-up.
export function useOpenInquiry(
  id: string,
  {
    signedIn,
    restricted,
    onRefused,
  }: { signedIn: boolean; restricted: boolean; onRefused: (refusal: AccountRefusal) => boolean },
) {
  const list = use(InquiryList);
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

  /** After a follow-up: no notification tells a suspended or banned member of an answer that came before it. */
  function refreshAfterReply() {
    if (restricted) void inquiry.refresh();
    list.refresh();
  }
  const { state, unchecked } = inquiry;
  const ticket = state.status === 'ready' && !unchecked ? state.value.ticket : null;
  const { show } = list;
  useEffect(() => {
    if (ticket) show(ticket);
  }, [ticket, show]);
  const seen = state.status === 'ready' && !unchecked ? seenInquiry(state.value) : null;
  useNotificationSignals(
    { signedIn, restricted, seen },
    {
      onArrival: (arrived) => {
        // A kind of a later version says nothing of what it is about: it may be this inquiry.
        const target = 'target' in arrived ? arrived.target : null;
        if (target && target.type !== 'SUPPORT_TICKET') return;
        if (!target || target.id === id) void inquiry.refresh();
      },
      onStale: () => void inquiry.refresh(),
    },
  );

  return { inquiry, refreshAfterReply, announcement };
}
