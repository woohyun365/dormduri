'use client';

import {
  HIDE_SUPPORT_TICKETS_MAX_IDS,
  type SupportTicketListResponse,
  type SupportTicketResponse,
} from '@repo/shared/support';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { useAuthSession, useRestrictedBar, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { sayDone } from '@/done/doneNotice';
import { useNotificationSignals } from '@/hooks/useNotificationSignals';
import { readAs } from '@/hooks/usePageRead';
import { usePicking, type Removal } from '@/hooks/usePicking';
import { useSendAway } from '@/hooks/useSendAway';
import { useWideWindow } from '@/hooks/useWideWindow';
import {
  InquiriesScreen,
  toInquiryRows,
  type InquiryGroup,
  type MoreRead,
} from '@/screens/support';
import { pickCopy } from '@/screens/ui/model/pickCopy';
import { inquiryPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { supportApi } from './api/supportApi';
import { useOpenRead } from './hooks/useOpenRead';
import { removeInParts } from '@/hooks/removeInParts';
import { InquiryList, joinGroups, withMore, withoutClosed } from './inquiryList';
import { inquiriesKeep } from './keptReads';

const PATH = servicePaths.inquiries;
const noneAsked: Readonly<Record<InquiryGroup, MoreRead>> = { active: 'idle', closed: 'idle' };
const unfailed = (at: MoreRead) => (at === 'failed' ? 'idle' : at);

/**
 * The controller of the member's inquiries (/support/inquiries) and of the page around an open one (`openId`, its controller
 * InquiryDetailPageClient in `children`): the open ones and the closed ones, twenty of each at a time and the next ones
 * under them. It stays while the member goes from one inquiry to another, so the list is read once and kept as the service
 * has it: again when a notification names an inquiry, when some may have been missed, after a follow-up, and when the member
 * comes back to the list. A window that shows only the open inquiry does not read it, nor does a suspended or banned
 * member's page, which has no list beside an inquiry. Closed ones the member picks leave the list, and an open inquiry that
 * left it is closed with it.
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
  const { replace } = useRouter();
  const { state, retry, change, extend, latest, refresh, whileSending } = useOpenRead(
    supportApi.inquiries,
    {
      keep: inquiriesKeep,
      when: page.signedIn && listed,
      onRefused,
      join: joinGroups,
    },
  );
  const [more, setMore] = useState(noneAsked);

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

  async function handleMore(group: InquiryGroup) {
    const set = (now: MoreRead) => setMore((current) => ({ ...current, [group]: now }));
    set('pending');
    const read = await latest();
    if (!read) return set('failed');
    const cursor = read[group].pageInfo.nextCursor;
    if (cursor === null) return set('idle');
    const answer = await supportApi.moreInquiries(group, cursor).catch(() => null);
    if (answer?.ok) {
      extend((read) => withMore(read, group, answer.data));
      set('idle');
    } else if (!answer || !sendAwayFrom(answer)) set('failed');
  }

  // Where the member is when the answer to a delete comes: one that comes after they left does not pull them back.
  const openNow = useRef<string>(undefined);
  useEffect(() => {
    openNow.current = openId;
    return () => {
      openNow.current = undefined;
    };
  }, [openId]);

  async function removeClosed(ids: readonly string[]): Promise<Removal> {
    const { removed, refusal } = await whileSending(() =>
      removeInParts(ids, HIDE_SUPPORT_TICKETS_MAX_IDS, supportApi.hide),
    );
    if (removed.length > 0) change((read) => withoutClosed(read, removed));
    if (refusal && sendAwayFrom(refusal)) return 'leaving';
    // The next ones take their place, and a list that was not as the service has it is read again.
    void refresh();
    const open = openNow.current;
    if (open !== undefined && removed.includes(open)) replace(serviceRoute(PATH));
    if (removed.length < ids.length) return refusal ? 'refused' : 'unreached';
    sayDone(pickCopy.removed(removed.length, '건'));
    return 'done';
  }
  const closedIds = state.status === 'ready' ? state.value.closed.items.map(({ id }) => id) : [];
  const picking = usePicking(closedIds, removeClosed);

  /** The row as the open inquiry has it, when that was read no earlier. */
  const latestOf = (item: SupportTicketResponse) =>
    openTicket?.id === item.id && openTicket.updatedAt >= item.updatedAt ? openTicket : item;

  const toPage = ({ items, pageInfo }: SupportTicketListResponse) => ({
    rows: toInquiryRows(items.map(latestOf), new Date()),
    hasMore: pageInfo.nextCursor !== null,
  });

  return (
    <GatedPage page={page}>
      <InquiriesScreen
        inquiries={readAs(state, ({ active, closed }) => ({
          active: toPage(active),
          closed: toPage(closed),
        }))}
        openId={openId}
        unreadCount={unreadCount}
        restricted={restricted}
        more={more}
        onMore={(group) => void handleMore(group)}
        picking={picking}
        onRetry={() => {
          setMore(({ active, closed }) => ({ active: unfailed(active), closed: unfailed(closed) }));
          retry();
        }}
      >
        <InquiryList value={told}>{children}</InquiryList>
      </InquiriesScreen>
    </GatedPage>
  );
}
