'use client';

import Link from 'next/link';
import { createContext, use, type ReactNode } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { tabLine, tabLook } from '@/screens/ui/controls/tabLine';
import {
  EmptyState,
  LoadStatus,
  StatusWord,
  WaitingMark,
  type BadgeTone,
} from '@/screens/ui/feedback';
import { Select, type AuthPalette } from '@/screens/ui/form';
import { NothingOpen } from '@/screens/ui/frame';
import { MoreRows, PlainList, SideListStatus, SideRow, SideSection } from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { reportReasonLabels } from '@/screens/ui/model/reportNames';
import { measurePath, reportPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { ListDetailPage, serviceRoute, type RestrictedBar } from '@/screens/ui/nav';
import {
  everyRecord,
  recordAddress,
  recordKinds,
  yearChoices,
  type RecordFilter,
} from '../model/recordFilter';
import { reportPageTitle } from '../model/recordNames';
import {
  measureLabels,
  measureReasonLabels,
  recordsCopy,
  reportStageLabels,
} from '../model/safetyCopy';
import type {
  MeasureRow,
  MoreRead,
  RecordEntry,
  ReportRow,
  SafetyRecords,
} from '../model/safetyRows';
import { PickedRecords, useRecordAddress } from './RecordAddress';

const stageTones: Record<ReportRow['stage'], BadgeTone> = {
  RECEIVED: 'neutral',
  IN_REVIEW: 'brand',
  RESOLVED: 'positive',
};

// The record of reports and measures (/account/records), one page apart from the block list (Owner OUX-Q6): what is still
// going on, the measures in force before the reports not resolved yet, and under it what has ended, both kinds in one order,
// twenty at a time. A group has no name while it has no rows. The tabs pick one kind and the list at their line's end a
// year, for both groups, and the address keeps them (Owner 2027-01-01). Every report and measure opens its own page
// (Owner OUX-Q25, OUX-Q27), where a measure is appealed, from lg beside the list, which stays as it is while one after another
// is opened (Owner 2027-01-01). With nothing reported and no measure the page says what will
// come here. Its parts have no boxes: each is a name over its rows (Owner 2026-12-28).
export function RecordsScreen({
  records,
  filter = everyRecord,
  changing = false,
  openPath,
  unreadCount,
  restricted,
  more = 'idle',
  onMore,
  onPickYear,
  onRetry,
  palette = 'auto',
  children,
}: {
  records: LoadState<SafetyRecords>;
  /** The tab and the year of the address. */
  filter?: RecordFilter;
  /** The records of that tab and year are being read; the ones before stay, and fade when that takes a while. */
  changing?: boolean;
  /** The report or measure the address opens, by its path. */
  openPath?: string;
  unreadCount: number;
  /** The bar of a suspended or banned member, who opens only the measure on them, in the restriction's frame. */
  restricted?: RestrictedBar;
  /** Reading the next ended records. */
  more?: MoreRead;
  onMore?: () => void;
  /** A year, or null for all of them. */
  onPickYear?: (year: number | null) => void;
  onRetry?: () => void;
  palette?: AuthPalette;
  /** The open record (ReportDetailScreen, MeasureDetailScreen), or RecordUnchosen. */
  children?: ReactNode;
}) {
  const opened = openPath !== undefined;
  const empty = records.status === 'ready' && isEmpty(records.value);
  // A tab or a year that could not be read keeps the way to another one.
  const tabs =
    records.status === 'ready' ? !empty : filter.kind !== everyRecord.kind || filter.year !== null;
  return (
    <PickedRecords value={filter}>
      <ListDetailPage
        current="records"
        unreadCount={unreadCount}
        restricted={restricted}
        homeHref={AUTH_ARRIVAL_PATH}
        open={opened ? 'record' : 'list'}
        alone={!opened && !tabs}
        palette={palette}
        title={recordsCopy.title}
        description={opened ? undefined : recordsCopy.description}
        list={
          <>
            {tabs ? (
              <RecordTabs
                filter={filter}
                path={openPath ?? servicePaths.records}
                years={records.status === 'ready' ? records.value.years : []}
                onPickYear={onPickYear}
              />
            ) : null}
            {opened ? (
              <SideListStatus list={records} changing={changing} />
            ) : (
              <LoadStatus
                status={phaseOf(records)}
                changing={changing}
                copy={recordsCopy.load}
                onRetry={onRetry}
              >
                <WaitingMark />
              </LoadStatus>
            )}
            {records.status !== 'ready' ? null : empty ? (
              opened ? null : (
                <EmptyState
                  picture="shield"
                  title={recordsCopy.empty.title}
                  description={recordsCopy.empty.detail}
                />
              )
            ) : (
              <OpenPath value={openPath}>
                <div aria-busy={changing} className={changing ? 'dim-late' : undefined}>
                  <Groups records={records.value} more={more} onMore={onMore} />
                </div>
              </OpenPath>
            )}
          </>
        }
      >
        {children}
      </ListDetailPage>
    </PickedRecords>
  );
}

/** Beside the list while no record is open. */
export function RecordUnchosen() {
  return <NothingOpen picture="shield">{recordsCopy.unchosen}</NothingOpen>;
}

const isEmpty = ({ years, open, ended }: SafetyRecords) =>
  years.length === 0 && open.length === 0 && ended.rows.length === 0;

/** The address of the record open beside the list, for the row that leads to it. */
const OpenPath = createContext<string | undefined>(undefined);

const EVERY_YEAR = 'ALL';

// The tabs are links that take this entry of the history, as the kinds of the notices, so going back leaves the records at
// once. Beside an open record they keep it open. The years stand at the end of their line, and under it where large text
// leaves no room.
function RecordTabs({
  filter,
  path,
  years,
  onPickYear,
}: {
  filter: RecordFilter;
  path: string;
  years: readonly number[];
  onPickYear?: (year: number | null) => void;
}) {
  const choices = yearChoices(years, filter.year);
  return (
    // The room over them is for their focus ring, as the list beside a record scrolls in itself.
    <div className={`${tabLine} mb-3 justify-between lg:pt-1 panes:px-3`}>
      <nav aria-label={recordsCopy.kindsName}>
        <ul className="flex flex-wrap gap-x-5">
          {recordKinds.map((kind) => {
            const here = filter.kind === kind;
            return (
              <li key={kind}>
                <Link
                  href={serviceRoute(recordAddress(path, { ...filter, kind }))}
                  replace
                  scroll={false}
                  aria-current={here ? 'page' : undefined}
                  className={tabLook(here)}
                >
                  {recordsCopy.kinds[kind]}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {choices.length === 0 ? null : (
        <Select
          look="words"
          label={recordsCopy.years.name}
          labelHidden
          placeholder={recordsCopy.years.every}
          windowTitle={recordsCopy.years.name}
          closeLabel={recordsCopy.years.close}
          options={[
            { value: EVERY_YEAR, label: recordsCopy.years.every },
            ...choices.map((year) => ({ value: String(year), label: recordsCopy.years.one(year) })),
          ]}
          value={filter.year === null ? EVERY_YEAR : String(filter.year)}
          onChange={(year) => onPickYear?.(year === EVERY_YEAR ? null : Number(year))}
        />
      )}
    </div>
  );
}

function Groups({
  records: { filter, open, ended },
  more,
  onMore,
}: {
  records: SafetyRecords;
  more: MoreRead;
  onMore?: () => void;
}) {
  const hasEnded = ended.rows.length > 0 || ended.hasMore;
  if (open.length === 0 && !hasEnded)
    return (
      <p className="py-14 text-center text-body text-fg-quiet">
        {recordsCopy.noneOfKind[filter.kind]}
      </p>
    );
  return (
    <div className="flex flex-col gap-3.5">
      {open.length > 0 ? (
        <SideSection title={recordsCopy.open}>
          <RecordList label={recordsCopy.open} records={open} />
        </SideSection>
      ) : null}
      {hasEnded ? (
        <SideSection title={recordsCopy.ended}>
          <MoreRows
            key={recordAddress('', filter)}
            hasMore={ended.hasMore}
            more={more}
            copy={recordsCopy}
            onMore={onMore}
          >
            <RecordList label={recordsCopy.ended} records={ended.rows} />
          </MoreRows>
        </SideSection>
      ) : null}
    </div>
  );
}

function RecordList({ label, records }: { label: string; records: readonly RecordEntry[] }) {
  return (
    <PlainList label={label}>
      {records.map((record) =>
        record.kind === 'report' ? (
          <ReportItem key={`report-${record.row.id}`} row={record.row} />
        ) : (
          <MeasureItem key={`measure-${record.row.id}`} row={record.row} />
        ),
      )}
    </PlainList>
  );
}

function ReportItem({ row }: { row: ReportRow }) {
  const path = reportPath(row.id);
  const address = useRecordAddress();
  return (
    <SideRow
      href={address(path)}
      current={use(OpenPath) === path}
      dense
      label={reportPageTitle(row)}
      note={`${reportReasonLabels[row.reason]} · ${row.receivedAt}`}
      value={<StatusWord tone={stageTones[row.stage]}>{reportStageLabels[row.stage]}</StatusWord>}
    />
  );
}

function MeasureItem({ row }: { row: MeasureRow }) {
  const path = measurePath(row.id);
  const address = useRecordAddress();
  return (
    <SideRow
      href={address(path)}
      current={use(OpenPath) === path}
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
