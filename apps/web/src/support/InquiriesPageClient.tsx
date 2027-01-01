'use client';

import type { SupportTicketResponse } from '@repo/shared/support';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { useAuthSession, useRestrictedBar, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { useNotificationSignals } from '@/hooks/useNotificationSignals';
import { readAs } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { useWideWindow } from '@/hooks/useWideWindow';
import { InquiriesScreen, toInquiryRows, type MoreRead } from '@/screens/support';
import { inquiryPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { supportApi } from './api/supportApi';
import { useOpenRead } from './hooks/useOpenRead';
import { InquiryList, joinInquiries } from './inquiryList';
import { inquiriesKeep } from './keptReads';

const PATH = servicePaths.inquiries;

/**
 * The controller of the member's inquiries (/support/inquiries) and of the page around an open one (`openId`, its controller
 * InquiryDetailPageClient in `children`): twenty at a time, the next ones under the list. It stays while the member goes from
 * one inquiry to another, so the list is read once and kept as the service has it: again when a notification names an inquiry,
 * when some may have been missed, after a follow-up, and when the member comes back to the list. A window that shows only the
 * open inquiry does not read it, nor does a suspended or banned member's page, which has no list beside an inquiry.
 */
export default function InquiriesPageClient({
  openId,
  children,
}: {
  openId?: string;
  children?: ReactNode;
}) {
  const path = openId === undefined ? PATH : inquiryPath(openId);
  const session = useAuthSession();
  const page = useSignedInPage(session, { path });
  const restricted = useRestrictedBar(session);
  const beside = useWideWindow('lg') && !restricted;
  const listed = openId === undefined || beside;

  // Beside an open inquiry the list only helps: what refuses it refuses the inquiry too, and that page sends the member away.
  const sendAway = useSendAway(PATH);
  // A press on the list comes back to the inquiry beside it.
  const sendAwayFrom = useSendAway(path);
  const alone = useRef(openId === undefined);
  useEffect(() => {
    alone.current = openId === undefined;
  }, [openId]);
  const onRefused = useCallback(
    (refusal: AccountRefusal) => alone.current && sendAway(refusal),
    [sendAway],
  );
  const { state, retry, extend, latest, refresh } = useOpenRead(supportApi.inquiries, {
    keep: inquiriesKeep,
    when: page.signedIn && listed,
    onRefused,
    join: joinInquiries,
  });
  const [more, setMore] = useState<MoreRead>('idle');

  const reading = useRef<() => void>(() => undefined);
  useEffect(() => {
    reading.current = () => {
      if (listed) void refresh();
    };
  });
  const refreshList = useCallback(() => reading.current(), []);
  const [openTicket, setOpenTicket] = useState<SupportTicketResponse>();
  const told = useMemo(() => ({ refresh: refreshList, show: setOpenTicket }), [refreshList]);

  const wasOpen = useRef(openId !== undefined);
  useEffect(() => {
    // Where the list was not read beside the inquiry, coming back to it reads it by itself (`when`).
    if (wasOpen.current && openId === undefined && beside) refreshList();
    wasOpen.current = openId !== undefined;
  }, [openId, beside, refreshList]);

  const unreadCount = useNotificationSignals(
    { signedIn: page.signedIn, restricted: restricted !== undefined, seen: null },
    {
      onArrival: (arrived) => {
        // A kind of a later version says nothing of what it is about: it may be an inquiry.
        const target = 'target' in arrived ? arrived.target : null;
        if (!target || target.type === 'SUPPORT_TICKET') refreshList();
      },
      onStale: refreshList,
    },
  );

  async function handleMore() {
    setMore('pending');
    const read = await latest();
    if (!read) return setMore('failed');
    const cursor = read.pageInfo.nextCursor;
    if (cursor === null) return setMore('idle');
    const answer = await supportApi.moreInquiries(cursor).catch(() => null);
    if (answer?.ok) {
      const { items, pageInfo } = answer.data;
      // An inquiry that got a message since the first page moved to the top; it stays where it was listed first.
      extend((read) => {
        const listed = new Set(read.items.map(({ id }) => id));
        return { items: [...read.items, ...items.filter(({ id }) => !listed.has(id))], pageInfo };
      });
      setMore('idle');
    } else if (!answer || !sendAwayFrom(answer)) setMore('failed');
  }

  /** The row as the open inquiry has it, when that was read no earlier. */
  const latestOf = (item: SupportTicketResponse) =>
    openTicket?.id === item.id && openTicket.updatedAt >= item.updatedAt ? openTicket : item;

  return (
    <GatedPage page={page}>
      <InquiriesScreen
        inquiries={readAs(state, ({ items, pageInfo }) => ({
          rows: toInquiryRows(items.map(latestOf), new Date()),
          hasMore: pageInfo.nextCursor !== null,
        }))}
        openId={openId}
        unreadCount={unreadCount}
        restricted={restricted}
        more={more}
        onMore={() => void handleMore()}
        onRetry={() => {
          setMore((at) => (at === 'failed' ? 'idle' : at));
          retry();
        }}
      >
        <InquiryList value={told}>{children}</InquiryList>
      </InquiriesScreen>
    </GatedPage>
  );
}
