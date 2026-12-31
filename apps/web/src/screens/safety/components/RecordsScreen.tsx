'use client';

import { ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import {
  Bar,
  EmptyState,
  LoadStatus,
  Skeleton,
  StatusWord,
  WaitingMark,
  type BadgeTone,
} from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { BlankPlainRow, MoreRows, PlainList, PlainRow, PlainSection } from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { reportReasonLabels } from '@/screens/ui/model/reportNames';
import { measurePath, reportPath } from '@/screens/ui/model/servicePaths';
import { ActivityPage, serviceRoute } from '@/screens/ui/nav';
import { reportName } from '../model/recordNames';
import {
  measureLabels,
  measureReasonLabels,
  recordsCopy,
  reportStageLabels,
} from '../model/safetyCopy';
import type {
  EndedRecord,
  MeasureRow,
  ReportRow,
  SafetyRecords,
  SeasonRecords,
} from '../model/safetyRows';

const stageTones: Record<ReportRow['stage'], BadgeTone> = {
  RECEIVED: 'neutral',
  IN_REVIEW: 'brand',
  RESOLVED: 'positive',
};

// The record of reports and measures (/account/records), one page apart from the block list (Owner OUX-Q6). What is
// still going on stands on top: the measures in force and the reports not resolved yet. The ended records fold by
// season below, newest season first, each a line with how many it holds that reads its list when opened, twenty at a
// time (Owner OUX-Q26, all folded at first 2026-12-29). Every report and measure opens its own page
// (Owner OUX-Q25, OUX-Q27), where a measure is appealed. With nothing reported and no measure the page says what will
// come here. Its parts have no boxes: each is a name over its rows (Owner 2026-12-28).
export function RecordsScreen({
  records,
  unreadCount,
  onOpenSeason,
  onMoreSeason,
  onRetry,
  palette = 'auto',
}: {
  records: LoadState<SafetyRecords>;
  unreadCount: number;
  /** Read a season's list: its line opened before it was read, or the read failed and is tried again. */
  onOpenSeason?: (key: string) => void;
  onMoreSeason?: (key: string) => void;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  return (
    <ActivityPage
      current="records"
      viewer={{ signedIn: true, unreadCount }}
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      title={recordsCopy.title}
      description={recordsCopy.description}
      descriptionShown="never"
    >
      <LoadStatus status={phaseOf(records)} copy={recordsCopy.load} onRetry={onRetry}>
        <WaitingMark />
      </LoadStatus>
      {records.status === 'ready' ? (
        <Parts records={records.value} onOpenSeason={onOpenSeason} onMoreSeason={onMoreSeason} />
      ) : null}
    </ActivityPage>
  );
}

function Parts({
  records,
  onOpenSeason,
  onMoreSeason,
}: {
  records: SafetyRecords;
  onOpenSeason?: (key: string) => void;
  onMoreSeason?: (key: string) => void;
}) {
  const { activeMeasures, openReports, seasons } = records;
  const id = useId();
  if (activeMeasures.length === 0 && openReports.length === 0 && seasons.length === 0)
    return (
      <EmptyState
        picture="shield"
        title={recordsCopy.empty.title}
        description={recordsCopy.empty.detail}
      />
    );
  return (
    <div className="lg:pt-4">
      {activeMeasures.length > 0 ? (
        <PlainSection id={`${id}-measures`} title={recordsCopy.activeMeasures}>
          <PlainList label={recordsCopy.activeMeasures}>
            {activeMeasures.map((row) => (
              <MeasureItem key={row.id} row={row} />
            ))}
          </PlainList>
        </PlainSection>
      ) : null}
      {openReports.length > 0 ? (
        <PlainSection id={`${id}-reports`} title={recordsCopy.openReports}>
          <PlainList label={recordsCopy.openReports}>
            {openReports.map((row) => (
              <ReportItem key={row.id} row={row} />
            ))}
          </PlainList>
        </PlainSection>
      ) : null}
      {activeMeasures.length === 0 && openReports.length === 0 ? (
        <p className="pb-6 text-body text-fg-quiet">{recordsCopy.nothingOpen}</p>
      ) : null}
      {seasons.length > 0 ? (
        <PlainSection id={`${id}-ended`} title={recordsCopy.ended}>
          <ul className="flex flex-col">
            {seasons.map((season) => (
              <li key={season.key}>
                <Season season={season} onOpen={onOpenSeason} onMore={onMoreSeason} />
              </li>
            ))}
          </ul>
        </PlainSection>
      ) : null}
    </div>
  );
}

/** The most rows a season's line gives at first, so its places are as many as what comes. */
const SEASON_ROWS = 20;

// One season's line: its name and counts, open or folded (a disclosure button over its region). Opening a line asks for
// its list, which the page reads once, and shows the read under the line; a failed read is tried again from there.
function Season({
  season,
  onOpen,
  onMore,
}: {
  season: SeasonRecords;
  onOpen?: (key: string) => void;
  onMore?: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const region = useId();
  const name = season.label ?? recordsCopy.noSeason;
  const records = season.records;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={region}
        onClick={() => {
          // One the tab kept shows at once and is read again behind it; a failed one has its own way to do that.
          if (!open && records?.status !== 'unavailable') onOpen?.(season.key);
          setOpen(!open);
        }}
        className="flex min-h-15 w-full items-center gap-3.5 rounded-control text-left text-body focus-visible:focus-ring"
      >
        <span className="min-w-0 flex-1 font-semibold wrap-anywhere">{name}</span>
        <span className="text-right text-fg-quiet">
          {recordsCopy.seasonCounts(season.reportCount, season.measureCount)}
        </span>
        <ChevronRight
          aria-hidden="true"
          className={`size-5 shrink-0 text-fg-subtle-large ${open ? 'rotate-90' : ''}`}
        />
      </button>
      <div id={region} hidden={!open} className="pb-4">
        {records === null && !open ? null : (
          <LoadStatus
            rowsStand
            status={records ? phaseOf(records) : 'loading'}
            copy={recordsCopy.seasonLoad}
            onRetry={() => onOpen?.(season.key)}
          >
            <BlankRecords rows={Math.min(season.reportCount + season.measureCount, SEASON_ROWS)} />
          </LoadStatus>
        )}
        {records?.status !== 'ready' ? null : (
          <MoreRows
            hasMore={records.value.hasMore}
            more={records.value.more}
            copy={recordsCopy}
            onMore={() => onMore?.(season.key)}
          >
            <PlainList label={name}>
              {records.value.rows.map((record) => (
                <EndedItem key={`${record.kind}-${record.row.id}`} record={record} />
              ))}
            </PlainList>
          </MoreRows>
        )}
      </div>
    </>
  );
}

function BlankRecords({ rows }: { rows: number }) {
  return (
    <Skeleton>
      <PlainList>
        {Array.from({ length: rows }, (_, at) => (
          <BlankPlainRow
            key={at}
            dense
            label={<Bar className={at % 2 ? 'w-32' : 'w-44'} />}
            note={<Bar className="w-36" />}
            value={<Bar className="w-16" />}
          />
        ))}
      </PlainList>
    </Skeleton>
  );
}

function EndedItem({ record }: { record: EndedRecord }) {
  return record.kind === 'report' ? (
    <ReportItem row={record.row} />
  ) : (
    <MeasureItem row={record.row} />
  );
}

function ReportItem({ row }: { row: ReportRow }) {
  return (
    <PlainRow
      href={serviceRoute(reportPath(row.id))}
      arrow="from-md"
      dense
      label={reportName(row)}
      note={`${reportReasonLabels[row.reason]} · ${row.receivedAt}`}
      value={<StatusWord tone={stageTones[row.stage]}>{reportStageLabels[row.stage]}</StatusWord>}
    />
  );
}

function MeasureItem({ row }: { row: MeasureRow }) {
  return (
    <PlainRow
      href={serviceRoute(measurePath(row.id))}
      arrow="from-md"
      dense
      label={measureLabels[row.action]}
      note={`${measureReasonLabels[row.reason]} · ${measurePeriod(row)}`}
      value={<MeasureState measure={row} />}
    />
  );
}

/** In force, taken back by an operator, or over. */
export function MeasureState({ measure }: { measure: MeasureRow }) {
  const { active, closure } = measure;
  return (
    <StatusWord tone={active ? 'caution' : 'neutral'}>
      {active ? recordsCopy.active : closure ? recordsCopy.closures[closure] : recordsCopy.over}
    </StatusWord>
  );
}

// A measure with an end shows its period, one in force without an end the day it began, and an ended one without an
// end (a warning) the day it was given.
export function measurePeriod(row: MeasureRow) {
  if (row.end) return recordsCopy.period(row.start, row.end);
  return row.active ? recordsCopy.from(row.start) : row.start;
}
