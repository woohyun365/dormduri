'use client';

import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { useAuthSession, useRestrictedBar, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { useWideWindow } from '@/hooks/useWideWindow';
import {
  RecordsScreen,
  toMeasureRow,
  toRecordRows,
  toReportRow,
  toSeasonLines,
} from '@/screens/safety';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { safetyApi, type OpenRecords } from './api/safetyApi';
import { useSeasonRecords, type SeasonRead } from './hooks/useSeasonRecords';

const PATH = servicePaths.records;

const toSeasonList = (read: SeasonRead | undefined, now: Date) => {
  if (!read) return null;
  return readAs(
    read.status === 'ready'
      ? { status: 'ready', value: read, failed: read.failed, retrying: read.retrying }
      : { status: read.status },
    ({ pages, shown, more }) => ({ ...toRecordRows(pages, shown, now), more }),
  );
};

// The controller of the record of reports and measures (/account/records). The page reads what is still going on and
// how much each season holds; a season's own list is read when its line opens. It is the page around an open report or measure
// too (`openPath`, its controller in `children`) and stays while the member goes from one to another, so the list is read once,
// and again when the member comes back to it. A window that shows only the open record does not read it, nor does a suspended
// or banned member's page, which has no list beside the measure.
export default function RecordsPageClient({
  openPath,
  children,
}: {
  openPath?: string;
  children?: ReactNode;
}) {
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: openPath ?? PATH });
  const restricted = useRestrictedBar(session);
  const beside = useWideWindow('lg') && !restricted;
  const opened = openPath !== undefined;
  const unreadCount = useUnreadNotifications(page.signedIn && !restricted);
  const sendAway = useSendAway(PATH);
  // Beside an open record the list only helps: what refuses it refuses the record too, and that page sends the member away.
  const alone = useRef(!opened);
  useEffect(() => {
    alone.current = !opened;
  }, [opened]);
  const onRefused = useCallback(
    (refusal: AccountRefusal) => alone.current && sendAway(refusal),
    [sendAway],
  );
  const { state, retry, readAgain } = usePageRead(safetyApi.openRecords, {
    keep: { name: 'records' },
    when: page.signedIn && (!opened || beside),
    onRefused,
  });
  // A press on a season comes back to the record beside it.
  const { seasons, open, showMore, refresh } = useSeasonRecords(useSendAway(openPath ?? PATH));
  const seasonsAgain = useRef<() => void>(() => undefined);
  useEffect(() => {
    seasonsAgain.current = () => void refresh();
  });
  const wasOpen = useRef(opened);
  useEffect(() => {
    if (wasOpen.current && !opened) {
      // Where the list was not read beside the record, coming back to it reads it by itself (`when`).
      if (beside) readAgain();
      seasonsAgain.current();
    }
    wasOpen.current = opened;
  }, [opened, beside, readAgain]);

  const draw = ({ measures, reports, summary }: OpenRecords) => {
    const now = new Date();
    return {
      activeMeasures: measures.map((measure) => toMeasureRow(measure, now)),
      openReports: reports.map((report) => toReportRow(report, now)),
      seasons: toSeasonLines(summary).map((line) => ({
        ...line,
        records: toSeasonList(seasons.get(line.key), now),
      })),
    };
  };

  return (
    <GatedPage page={page}>
      <RecordsScreen
        records={readAs(state, draw)}
        openPath={openPath}
        unreadCount={unreadCount}
        restricted={restricted}
        onOpenSeason={(season) => void open(season)}
        onMoreSeason={(season) => void showMore(season)}
        onRetry={retry}
      >
        {children}
      </RecordsScreen>
    </GatedPage>
  );
}
