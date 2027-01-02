'use client';

import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AccountRefusal } from '@/auth/api';
import { useAuthSession, useRestrictedBar, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { useWideWindow } from '@/hooks/useWideWindow';
import {
  everyRecord,
  RECORD_PAGE,
  recordAddress,
  RecordsScreen,
  type MoreRead,
  type RecordFilter,
} from '@/screens/safety';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { afterWindowReturn } from '@/screens/ui/overlay';
import { safetyApi } from './api/safetyApi';
import { joinRecords, toSafetyRecords, withMoreEnded } from './recordsRead';

const PATH = servicePaths.records;

// The controller of the record of reports and measures (/account/records): the tab and the year of the address, what is
// still going on and twenty of what has ended, the next ones under them. It is the page around an open report or measure
// too (`openPath`, its controller in `children`) and stays while the member goes from one to another, so the list is read once,
// and again, as far down as it shows, when the member comes back to it. A window that shows only the open record does not
// read it, nor does a suspended or banned member's page, which has no list beside the measure.
export default function RecordsPageClient({
  openPath,
  filter: { kind, year } = everyRecord,
  children,
}: {
  openPath?: string;
  filter?: RecordFilter;
  children?: ReactNode;
}) {
  const path = openPath ?? PATH;
  const filter = useMemo((): RecordFilter => ({ kind, year }), [kind, year]);
  const session = useAuthSession();
  const page = useSignedInPage(session, { path });
  const restricted = useRestrictedBar(session);
  const beside = useWideWindow('lg') && !restricted;
  const opened = openPath !== undefined;
  const unreadCount = useUnreadNotifications(page.signedIn && !restricted);
  const { replace } = useRouter();
  const sendAway = useSendAway(PATH);
  // A press on the list comes back to the record beside it.
  const sendAwayFrom = useSendAway(path);
  // Beside an open record the list only helps: what refuses it refuses the record too, and that page sends the member away.
  const alone = useRef(!opened);
  useEffect(() => {
    alone.current = !opened;
  }, [opened]);
  const onRefused = useCallback(
    (refusal: AccountRefusal) => alone.current && sendAway(refusal),
    [sendAway],
  );

  const shown = useRef(RECORD_PAGE);
  // The list keeps the pick it was read for: the one before stays while another is read.
  const read = useCallback(
    (signal: AbortSignal) => safetyApi.records(filter, shown.current, signal),
    [filter],
  );
  const name = `records${recordAddress('', filter)}`;
  const { state, stale, unchecked, retry, readAgain, extend, latest } = usePageRead(read, {
    keep: { name },
    when: page.signedIn && (!opened || beside),
    onRefused,
    join: joinRecords,
  });
  const shows = state.status === 'ready' && !stale ? state.value.shown : RECORD_PAGE;
  // Before the effect that reads.
  useLayoutEffect(() => {
    shown.current = shows;
  }, [shows]);

  const wasOpen = useRef(opened);
  useEffect(() => {
    // Where the list was not read beside the record, coming back to it reads it by itself (`when`).
    if (wasOpen.current && !opened && beside) readAgain();
    wasOpen.current = opened;
  }, [opened, beside, readAgain]);

  const [moreRead, setMoreRead] = useState<{ of: string; at: MoreRead | 'unread' }>({
    of: name,
    at: 'idle',
  });
  const asked = moreRead.of === name ? moreRead.at : 'idle';
  // A press the list itself was not read for has failed until the list is read.
  const unread = unchecked || (state.status === 'ready' && state.failed === true);
  const more = asked !== 'unread' ? asked : unread ? 'failed' : 'idle';

  async function handleMore() {
    if (stale) return;
    // What this pick's next records came to; another one chosen meanwhile has next ones of its own.
    const setMore = (at: typeof moreRead.at) =>
      setMoreRead((current) => (current.of === name ? { of: name, at } : current));
    setMoreRead({ of: name, at: 'pending' });
    const own = await latest();
    if (!own) return setMore('unread');
    const count = own.shown + RECORD_PAGE;
    const answer = await safetyApi.moreEnded(filter, own.ended, count).catch(() => null);
    if (answer?.ok) {
      extend((records) => withMoreEnded(records, answer.data, count));
      setMore('idle');
    } else if (!answer || !sendAwayFrom(answer)) setMore('failed');
  }

  return (
    <GatedPage page={page}>
      <RecordsScreen
        records={readAs(state, (records) => toSafetyRecords(records, new Date()))}
        filter={filter}
        changing={stale}
        openPath={openPath}
        unreadCount={unreadCount}
        restricted={restricted}
        more={more}
        onMore={() => void handleMore()}
        onPickYear={(picked) => {
          const address = recordAddress(path, { kind, year: picked });
          // The list of years took an entry of the history, which goes first.
          afterWindowReturn(() => replace(serviceRoute(address), { scroll: false }));
        }}
        onRetry={retry}
      >
        {children}
      </RecordsScreen>
    </GatedPage>
  );
}
