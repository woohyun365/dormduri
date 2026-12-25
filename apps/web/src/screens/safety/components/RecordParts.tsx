import { MessageSquareText, SearchX } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import { UpLink } from '@/screens/ui/controls/UpLink';
import { Bar, EmptyState, Skeleton, StatusBadge, WordsBar } from '@/screens/ui/feedback';
import { PageSection } from '@/screens/ui/frame';
import { ItemList, ItemRow } from '@/screens/ui/list';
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

// The appeal part of a report's or a measure's page: the appeal written, a row that opens its inquiry with the
// inquiry's state and what was decided on it, or what an appeal does and the way to write one. A measure that came from
// such a decision says that it takes none.
export function AppealPart({
  appeal,
  takesNone = false,
  hint,
  action,
  href,
}: {
  appeal: AppealLink | null;
  takesNone?: boolean;
  hint: string;
  action: string;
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
              icon={MessageSquareText}
              title={appealCopy.written}
              meta={appealCopy.sent(appeal.sentAt)}
              trailing={
                <StatusBadge tone={inquiryTone(appeal.status)}>
                  {appeal.decision ? appealDecisionCopy.badge : supportStatusLabels[appeal.status]}
                </StatusBadge>
              }
            />
          </ItemList>
          {appeal.decision ? null : <p className="text-label text-fg-muted">{appealCopy.follow}</p>}
        </div>
      ) : takesNone ? (
        <AppealTakesNone />
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-panel border border-stroke-subtle bg-layer-default p-4">
          <p className="text-body-sm break-keep text-fg-muted">{hint}</p>
          <Link href={serviceRoute(href)} className={secondaryButton}>
            {action}
          </Link>
        </div>
      )}
    </PageSection>
  );
}

/** In the place of the way to appeal, on a measure that came from the decision on one (IE-R9). */
export function AppealTakesNone() {
  return (
    <p className="rounded-panel border border-stroke-subtle bg-layer-default p-4 text-body-sm break-keep text-fg-muted">
      {appealDecisionCopy.takesNone}
    </p>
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
