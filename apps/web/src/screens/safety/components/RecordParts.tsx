import { Scale, SearchX } from 'lucide-react';
import type { ReactNode } from 'react';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import { UpLink } from '@/screens/ui/controls/UpLink';
import {
  Bar,
  EmptyState,
  Skeleton,
  StatusBadge,
  WordsBar,
  type BadgeTone,
} from '@/screens/ui/feedback';
import { PageSection } from '@/screens/ui/frame';
import { BlankRow, ItemList, ItemRow } from '@/screens/ui/list';
import { inquiryPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import {
  AppealDecisionNotice,
  appealDecisionCopy,
  inquiryTone,
  supportStatusLabels,
} from '@/screens/support';
import { appealCopy } from '../model/safetyCopy';
import type { AppealLink } from '../model/safetyRows';

/** One line of a record's facts; a muted line says what is not there. */
export type Fact = { readonly label: string; readonly value: ReactNode; readonly muted?: boolean };

const factsPanel =
  'flex flex-col gap-3 rounded-panel border border-stroke-subtle bg-layer-default p-4 text-body-sm';

// A record's facts as a list of labels and values in one panel (the block card's look).
export function Facts({ facts }: { facts: readonly Fact[] }) {
  return (
    <dl className={factsPanel}>
      {facts.map((fact) => (
        <div key={fact.label} className="flex flex-col gap-0.5">
          <dt className="text-label text-fg-muted">{fact.label}</dt>
          <dd className={`break-keep whitespace-pre-line ${fact.muted ? 'text-fg-muted' : ''}`}>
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
    <Skeleton className={factsPanel}>
      {labels.map((label, at) => (
        <div key={label} className="flex flex-col gap-0.5">
          <span className="text-label">
            <WordsBar of={label} />
          </span>
          <span>
            <Bar className={at % 2 ? 'w-24' : 'w-40'} />
          </span>
        </div>
      ))}
    </Skeleton>
  );
}

/** The appeal written: where it stands, as a badge on its row and a line under it. */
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

// The appeal part of a report's, a measure's and the restricted member's page: one row, which leads to the way to write
// one or opens the inquiry of the one written, with what was decided on it. A measure that came from such a decision
// says that it takes none.
export function AppealPart({
  appeal,
  takesNone = false,
  line,
  href,
}: {
  appeal: SentAppeal | null;
  takesNone?: boolean;
  /** What to know before writing one, under the row's title. */
  line: string;
  /** The new inquiry of the appeal kind about this record. */
  href: string;
}) {
  return (
    <PageSection title={appealCopy.title}>
      {appeal ? (
        <div className="flex flex-col gap-2">
          {appeal.decision ? <AppealDecisionNotice outcome={appeal.decision} /> : null}
          <ItemList label={appealCopy.title}>
            <ItemRow
              href={serviceRoute(inquiryPath(appeal.inquiryId))}
              icon={Scale}
              title={appealCopy.written}
              meta={appealCopy.sent(appeal.sentAt)}
              trailing={<StatusBadge tone={appeal.badge.tone}>{appeal.badge.label}</StatusBadge>}
            />
          </ItemList>
          {appeal.decision ? null : <p className="text-label text-fg-muted">{appeal.note}</p>}
        </div>
      ) : takesNone ? (
        <p className="rounded-panel border border-stroke-subtle bg-layer-default p-4 text-body-sm break-keep text-fg-muted">
          {appealDecisionCopy.takesNone}
        </p>
      ) : (
        <ItemList label={appealCopy.title}>
          <ItemRow href={serviceRoute(href)} icon={Scale} title={appealCopy.write} meta={line} />
        </ItemList>
      )}
    </PageSection>
  );
}

/** The appeal part while its record is read, with the room of the way to write one. */
export function AppealSkeleton({ line }: { line: string }) {
  return (
    <PageSection title={appealCopy.title}>
      <Skeleton>
        <ItemList>
          <BlankRow icon title={<WordsBar of={appealCopy.write} />} meta={<WordsBar of={line} />} />
        </ItemList>
      </Skeleton>
    </PageSection>
  );
}

// A record that is not the member's own or is gone reads the same: not found, with the way back to the records.
export function RecordMissing({
  copy,
}: {
  copy: { readonly title: string; readonly detail: string; readonly action: string };
}) {
  return (
    <EmptyState
      icon={SearchX}
      title={copy.title}
      description={copy.detail}
      action={
        <UpLink href={serviceRoute(servicePaths.records)} className={secondaryButton}>
          {copy.action}
        </UpLink>
      }
    />
  );
}
