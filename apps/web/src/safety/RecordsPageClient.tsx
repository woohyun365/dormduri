'use client';

import { useEffect, useEffectEvent } from 'react';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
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
// how much each season holds; a season's own list is read when its line opens, the newest season's right away.
export default function RecordsPageClient() {
  const page = useSignedInPage(useAuthSession(), { path: PATH });
  const unreadCount = useUnreadNotifications(page.signedIn);
  const sendAway = useSendAway(PATH);
  const { state, retry } = usePageRead(safetyApi.openRecords, {
    keep: { name: 'records' },
    when: page.signedIn,
    onRefused: sendAway,
  });
  const { seasons, open, showMore } = useSeasonRecords(sendAway);

  const newest = state.status === 'ready' ? toSeasonLines(state.value.summary)[0]?.key : undefined;
  const { signedIn } = page;
  const openNewest = useEffectEvent((season: string) => void open(season));
  useEffect(() => {
    if (newest !== undefined && signedIn) openNewest(newest);
  }, [newest, signedIn]);

  const draw = ({ measures, reports, summary }: OpenRecords) => {
    const now = new Date();
    return {
      activeMeasures: measures.map((measure) => toMeasureRow(measure, now)),
      openReports: reports.map((report) => toReportRow(report, now)),
      seasons: toSeasonLines(summary).map((line) => ({
        ...line,
        startsOpen: line.key === newest,
        records: toSeasonList(seasons.get(line.key), now),
      })),
    };
  };

  return (
    <GatedPage page={page}>
      <RecordsScreen
        records={readAs(state, draw)}
        unreadCount={unreadCount}
        onOpenSeason={(season) => void open(season)}
        onMoreSeason={(season) => void showMore(season)}
        onRetry={retry}
      />
    </GatedPage>
  );
}
