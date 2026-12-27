'use client';

import { ChevronDown, FileSearch, Flag, ShieldAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { EmptyState, LoadStatus, StatusBadge, type BadgeTone } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { PageSection } from '@/screens/ui/frame';
import { ItemList, ItemRow, ListSkeleton } from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { measurePath, reportPath } from '@/screens/ui/model/servicePaths';
import { ActivityPage, crumbs, serviceRoute } from '@/screens/ui/nav';
import {
  measureLabels,
  measureReasonLabels,
  recordsCopy,
  reportReasonLabels,
  reportStageLabels,
  reportTargetLabels,
} from '../model/safetyCopy';
import type {
  EndedRecord,
  MeasureRow,
  ReportRow,
  SafetyRecords,
  SeasonRecords,
} from '../model/safetyRows';
import { MoreRows } from './MoreRows';

export const stageTones: Record<ReportRow['stage'], BadgeTone> = {
  RECEIVED: 'neutral',
  IN_REVIEW: 'brand',
  RESOLVED: 'positive',
};

// The record of reports and measures (/account/records), one page apart from the block list (Owner OUX-Q6). What is
// still going on stands on top: the measures in force and the reports not resolved yet. The ended records fold by
// season below, newest season first, each a line with how many it holds; the newest one starts open and a line reads its
// list when opened, twenty at a time (Owner OUX-Q26). Every report and measure opens its own page
// (Owner OUX-Q25, OUX-Q27), where a measure is appealed. With nothing reported and no measure the page says what will
// come here.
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
      back={[crumbs.me]}
      title={recordsCopy.title}
      description={recordsCopy.description}
    >
      <LoadStatus status={phaseOf(records)} copy={recordsCopy.load} onRetry={onRetry}>
        <ListSkeleton heading rows={3} icon description meta trailing />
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
  if (activeMeasures.length === 0 && openReports.length === 0 && seasons.length === 0)
    return (
      <EmptyState
        icon={Flag}
        title={recordsCopy.empty.title}
        description={recordsCopy.empty.detail}
      />
    );
  return (
    <>
      {activeMeasures.length > 0 ? (
        <PageSection title={recordsCopy.activeMeasures}>
          <ItemList label={recordsCopy.activeMeasures}>
            {activeMeasures.map((row) => (
              <MeasureItem key={row.id} row={row} />
            ))}
          </ItemList>
        </PageSection>
      ) : null}
      {openReports.length > 0 ? (
        <PageSection title={recordsCopy.openReports}>
          <ItemList label={recordsCopy.openReports}>
            {openReports.map((row) => (
              <ReportItem key={row.id} row={row} />
            ))}
          </ItemList>
        </PageSection>
      ) : null}
      {activeMeasures.length === 0 && openReports.length === 0 ? (
        <p className="rounded-panel border border-stroke-subtle bg-layer-default px-4 py-3 text-body-sm text-fg-muted">
          {recordsCopy.nothingOpen}
        </p>
      ) : null}
      {seasons.length > 0 ? (
        <PageSection title={recordsCopy.ended}>
          <ul className="flex flex-col gap-3">
            {seasons.map((season) => (
              <li key={season.key}>
                <Season season={season} onOpen={onOpenSeason} onMore={onMoreSeason} />
              </li>
            ))}
          </ul>
        </PageSection>
      ) : null}
    </>
  );
}

/** The most rows a season's line gives at first, so its places are as many as what comes. */
const SEASON_ROWS = 20;

// One season's line: its name and counts, open or folded (a disclosure button over its region). Opening a line asks for
// its list, which the page reads once, and shows the read in the line; a failed read is tried again from there.
function Season({
  season,
  onOpen,
  onMore,
}: {
  season: SeasonRecords;
  onOpen?: (key: string) => void;
  onMore?: (key: string) => void;
}) {
  const [open, setOpen] = useState(season.startsOpen);
  const region = useId();
  const name = season.label ?? recordsCopy.noSeason;
  const records = season.records;
  return (
    <div className="rounded-panel border border-stroke-subtle bg-layer-default">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={region}
        onClick={() => {
          // One the tab kept shows at once and is read again behind it; a failed one has its own way to do that.
          if (!open && records?.status !== 'unavailable') onOpen?.(season.key);
          setOpen(!open);
        }}
        className="flex min-h-target-primary w-full items-center gap-3 rounded-panel px-4 py-3 text-left focus-visible:focus-ring"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-body-sm font-medium text-fg-neutral">{name}</span>
          <span className="text-label text-fg-muted">
            {recordsCopy.seasonCounts(season.reportCount, season.measureCount)}
          </span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 shrink-0 text-fg-muted ${open ? 'rotate-180' : ''}`}
        />
      </button>
      <div id={region} hidden={!open} className="border-t border-stroke-subtle p-3">
        {records === null && !open ? null : (
          <LoadStatus
            status={records ? phaseOf(records) : 'loading'}
            copy={recordsCopy.seasonLoad}
            onRetry={() => onOpen?.(season.key)}
          >
            <ListSkeleton
              rows={Math.min(season.reportCount + season.measureCount, SEASON_ROWS)}
              icon
              description
              meta
              trailing
            />
          </LoadStatus>
        )}
        {records?.status !== 'ready' ? null : (
          <MoreRows
            hasMore={records.value.hasMore}
            more={records.value.more}
            copy={recordsCopy}
            onMore={() => onMore?.(season.key)}
          >
            <ItemList label={name}>
              {records.value.rows.map((record) => (
                <EndedItem key={`${record.kind}-${record.row.id}`} record={record} />
              ))}
            </ItemList>
          </MoreRows>
        )}
      </div>
    </div>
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
    <ItemRow
      href={serviceRoute(reportPath(row.id))}
      icon={FileSearch}
      title={`${reportTargetLabels[row.targetType]} · ${row.targetLabel}`}
      description={reportReasonLabels[row.reason]}
      meta={recordsCopy.received(row.receivedAt)}
      trailing={
        <StatusBadge tone={stageTones[row.stage]}>{reportStageLabels[row.stage]}</StatusBadge>
      }
    />
  );
}

function MeasureItem({ row }: { row: MeasureRow }) {
  return (
    <ItemRow
      href={serviceRoute(measurePath(row.id))}
      icon={ShieldAlert}
      title={measureLabels[row.action]}
      description={`${measureReasonLabels[row.reason]} · ${row.scopeLabel}`}
      meta={measurePeriod(row)}
      trailing={
        <StatusBadge tone={row.active ? 'caution' : 'neutral'}>{measureState(row)}</StatusBadge>
      }
    />
  );
}

/** In force, taken back by an operator, or over. */
export const measureState = ({ active, closure }: MeasureRow) =>
  active ? recordsCopy.active : closure ? recordsCopy.closures[closure] : recordsCopy.over;

// A measure with an end shows its period, one in force without an end the day it began, and an ended one without an
// end (a warning) the day it was given.
export function measurePeriod(row: MeasureRow) {
  if (row.end) return recordsCopy.period(row.start, row.end);
  return row.active ? recordsCopy.from(row.start) : row.start;
}
