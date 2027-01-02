import { Info } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { secondaryButton, tallQuietButton } from '@/screens/ui/controls/buttons';
import { UpLink } from '@/screens/ui/controls/UpLink';
import {
  Bar,
  EmptyState,
  Skeleton,
  StatusWord,
  WordsBar,
  type BadgeTone,
} from '@/screens/ui/feedback';
import { PlainList, PlainRow } from '@/screens/ui/list';
import { inquiryPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import {
  AppealDecisionNotice,
  appealDecisionCopy,
  inquiryTone,
  supportStatusLabels,
} from '@/screens/support';
import { appealCopy, seasonCopy } from '../model/safetyCopy';
import type { AppealLink } from '../model/safetyRows';
import { useRecordAddress } from './RecordAddress';

/** A part of a record's page: no box, with a line that parts it from the one before. */
export function RecordPart({ children }: { children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-stroke-subtle pt-7 pb-2">
      {children}
    </section>
  );
}

/** One line of a record's facts; a muted line says what is not there. */
export type Fact = { readonly label: string; readonly value: ReactNode; readonly muted?: boolean };

/** The season of a record, also of one that has none. */
export const seasonFact = (season: string | null): Fact => ({
  label: seasonCopy.name,
  value: season ?? seasonCopy.none,
  muted: season === null,
});

const line =
  'flex gap-5 py-3 text-body max-md:flex-col max-md:gap-0.5 large-text:flex-col large-text:gap-0.5';
const nameWidth = 'w-30 shrink-0 text-fg-quiet max-md:w-auto max-md:text-body-sm large-text:w-auto';

// A record's facts in two columns, the names and their values; on a phone, and where large text leaves no room, each
// value stands under its name.
export function Facts({ facts }: { facts: readonly Fact[] }) {
  return (
    <dl className="flex flex-col first:-mt-3 last:-mb-3">
      {facts.map((fact) => (
        <div key={fact.label} className={line}>
          <dt className={nameWidth}>{fact.label}</dt>
          <dd
            className={`min-w-0 flex-1 break-keep wrap-anywhere whitespace-pre-line ${fact.muted ? 'text-fg-quiet' : ''}`}
          >
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The facts while they are read, blank as a whole: a bar for each name (`labels`) and each value. */
export function FactsSkeleton({ labels }: { labels: readonly string[] }) {
  return (
    <Skeleton className="flex flex-col first:-mt-3 last:-mb-3">
      {labels.map((label, at) => (
        <div key={label} className={line}>
          <span className={nameWidth}>
            <WordsBar of={label} />
          </span>
          <span className="min-w-0 flex-1">
            <Bar className={at % 2 ? 'w-24' : 'w-40'} />
          </span>
        </div>
      ))}
    </Skeleton>
  );
}

/** The appeal written: where it stands, as a word on its row and a line under it. */
export type SentAppeal = {
  readonly inquiryId: string;
  readonly sentAt: string;
  readonly badge: { readonly tone: BadgeTone; readonly label: string };
  readonly note: string;
  /** What the operators decided on it; only a decided appeal has it. */
  readonly decision?: AppealLink['decision'];
};

/** The appeal of a report's or a measure's page, with the state of its inquiry. */
export function toSentAppeal(appeal: AppealLink | null): SentAppeal | null {
  if (!appeal) return null;
  const { inquiryId, sentAt, status, decision } = appeal;
  return {
    inquiryId,
    sentAt,
    decision,
    badge: {
      tone: inquiryTone(status),
      label: decision ? appealDecisionCopy.badge : supportStatusLabels[status],
    },
    note: appealCopy.follow,
  };
}

/** The button that writes an appeal with what to know before it: beside it where both fit in a line, under it on a phone. */
export const appealWay =
  'flex flex-col items-start gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3.5';

// What to know before an appeal is written, always in sight with its button: only one can be written about a measure.
// The mark ties the words to the button (Owner 2026-12-29).
export function AppealKnown({ children }: { children: string }) {
  return (
    <p className="flex items-start gap-1.5 text-body-sm break-keep text-fg-quiet">
      <Info aria-hidden="true" className="mt-0.5 size-4.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

// The appeal of a report's or a measure's page: the way to write one with what to know before, or the one written, which
// opens its inquiry, with what was decided on it. A measure that came from such a decision says that it takes none.
export function AppealPart({
  heading: Heading = 'h3',
  appeal,
  takesNone = false,
  line: known,
  href,
}: {
  /** The level of the part's name: under the result it appeals, or a part of the page. */
  heading?: 'h2' | 'h3';
  appeal: SentAppeal | null;
  takesNone?: boolean;
  /** What to know before writing one, with the button. */
  line: string;
  /** The new inquiry of the appeal kind about this record. */
  href: string;
}) {
  if (!appeal && !takesNone)
    return (
      <div className={`${appealWay} pt-3 first:pt-0`}>
        <Heading className="sr-only">{appealCopy.title}</Heading>
        <Link href={serviceRoute(href)} className={tallQuietButton}>
          {appealCopy.write}
        </Link>
        <AppealKnown>{known}</AppealKnown>
      </div>
    );
  return (
    <div className="flex flex-col gap-1 pt-3 first:pt-0">
      <Heading className="text-body-sm font-semibold text-fg-quiet">{appealCopy.title}</Heading>
      {appeal ? (
        <>
          {appeal.decision ? <AppealDecisionNotice outcome={appeal.decision} /> : null}
          <PlainList label={appealCopy.title}>
            <PlainRow
              href={serviceRoute(inquiryPath(appeal.inquiryId))}
              arrow="from-md"
              label={appealCopy.written}
              note={appealCopy.sent(appeal.sentAt)}
              value={<StatusWord tone={appeal.badge.tone}>{appeal.badge.label}</StatusWord>}
            />
          </PlainList>
          {appeal.decision ? null : <p className="text-body-sm text-fg-quiet">{appeal.note}</p>}
        </>
      ) : (
        <p className="text-body break-keep">{appealDecisionCopy.takesNone}</p>
      )}
    </div>
  );
}

// A record that is not the member's own or is gone reads the same: not found, with the way back to the records.
export function RecordMissing({
  copy,
}: {
  copy: { readonly title: string; readonly detail: string; readonly action: string };
}) {
  const address = useRecordAddress();
  return (
    <EmptyState
      picture="document"
      title={copy.title}
      description={copy.detail}
      action={
        <UpLink href={address(servicePaths.records)} className={secondaryButton}>
          {copy.action}
        </UpLink>
      }
    />
  );
}
