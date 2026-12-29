'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import {
  Bar,
  LoadStatus,
  Skeleton,
  StatusBadge,
  WordsBar,
  type BadgeTone,
} from '@/screens/ui/feedback';
import { FormMessage, type AuthPalette } from '@/screens/ui/form';
import { PlainList, PlainRow, PlainSection } from '@/screens/ui/list';
import type { LoadState } from '@/screens/ui/model/loadState';
import {
  appealPath,
  inquiryPath,
  measurePath,
  servicePaths,
} from '@/screens/ui/model/servicePaths';
import { RestrictedPage, serviceRoute, type RestrictedBar } from '@/screens/ui/nav';
import { AppealDecisionNotice, appealDecisionCopy, inquiryFormPath } from '@/screens/support';
import { restrictedCopy as copy } from '../model/restrictedCopy';
import type { Restriction, RestrictionAppealState, RestrictionSummary } from '../model/restriction';
import { appealCopy, measureLabels, measureReasonLabels } from '../model/safetyCopy';
import { AppealKnown } from './RecordParts';

const badges: Record<RestrictionAppealState, { tone: BadgeTone; label: string }> = {
  reviewing: { tone: 'brand', label: copy.appeal.reviewingBadge },
  asked: { tone: 'caution', label: copy.appeal.askedBadge },
  reviewed: { tone: 'neutral', label: copy.appeal.reviewedBadge },
};

// The one page a suspended or banned member lands on (/restricted, docs/policies/authentication.md AU-R164): until
// when first (Owner 2026-12-28), then why, since when and on what ground, its one appeal, the other measures in force
// and the ways that stay open. The title and the end come from the session, so they stand while the measure is read and
// when it cannot be. Nothing of the reporter, the report or how the measure was weighed is here
// (docs/policies/incident-enforcement.md).
export function RestrictedScreen({
  summary,
  restriction,
  bar,
  onRetry,
  palette = 'auto',
}: {
  /** What the session says; none until it is checked. */
  summary: RestrictionSummary | null;
  /** The measure, or null when the service has none for the restriction. */
  restriction: LoadState<Restriction | null>;
  bar: RestrictedBar;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const measure = restriction.status === 'ready' ? restriction.value : null;
  const shown = measure ?? summary;
  const banned = shown?.kind === 'PERMANENT_BAN';
  const checking = !shown && restriction.status === 'loading';
  return (
    <RestrictedPage
      bar={bar}
      layout="column"
      back={false}
      palette={palette}
      eyebrow={
        shown || checking ? (
          <p className="text-body-sm font-bold text-fg-caution">
            {checking ? (
              <WordsBar of={copy.badge.suspended} />
            ) : banned ? (
              copy.badge.banned
            ) : (
              copy.badge.suspended
            )}
          </p>
        ) : null
      }
      title={
        shown ? (
          <TitleLines of={(banned ? copy.banned : copy.suspended).title} />
        ) : (
          copy.loadingTitle
        )
      }
      titleLines={2}
      reading={checking}
      description={
        shown ? (
          <span className="block pt-2 text-body-lg break-keep text-fg-muted">
            {banned ? (
              copy.banned.detail
            ) : shown.end ? (
              <>
                <strong className="font-bold text-fg-neutral">{shown.end}</strong>
                {copy.suspended.until}
              </>
            ) : (
              copy.suspended.openEnded
            )}
          </span>
        ) : undefined
      }
    >
      <LoadStatus
        // No measure to show says so in its own alert.
        status={restriction.status === 'ready' && !measure ? 'missing' : restriction.status}
        copy={copy.load}
        onRetry={onRetry}
      >
        <MeasureReading />
      </LoadStatus>
      {measure ? (
        <>
          <Measure measure={measure} />
          <Appeal measure={measure} />
        </>
      ) : restriction.status === 'ready' ? (
        <FormMessage detail={copy.unknown.detail}>{copy.unknown.title}</FormMessage>
      ) : null}
      <div className="border-t border-stroke-subtle pt-6">
        {measure && measure.others.length > 0 ? (
          <PlainSection id="restricted-others" title={copy.others}>
            <PlainList label={copy.others}>
              {measure.others.map((row) => (
                <PlainRow
                  key={row.id}
                  href={serviceRoute(measurePath(row.id))}
                  label={measureLabels[row.action]}
                  note={measureReasonLabels[row.reason]}
                />
              ))}
            </PlainList>
          </PlainSection>
        ) : null}
        <Ways />
      </div>
    </RestrictedPage>
  );
}

// The title in two lines, its last word on the second.
function TitleLines({ of }: { of: string }) {
  const last = of.lastIndexOf(' ');
  return (
    <>
      {of.slice(0, last)} <br />
      {of.slice(last + 1)}
    </>
  );
}

const factLabels = [copy.reason, copy.start, copy.basis];

// The measure while it is read: its names and values blank, and the room of the way to appeal it.
function MeasureReading() {
  return (
    <Skeleton className="flex flex-col gap-6">
      <MeasureFacts
        facts={factLabels.map((label) => [
          <WordsBar key={label} of={label} />,
          <Bar key="value" className="w-40" />,
        ])}
      />
      <div className="flex flex-col gap-2.5">
        <div className="min-h-control rounded-action border border-stroke-subtle sm:w-40" />
        <p className="text-body-sm">
          <WordsBar of={copy.appeal.once} />
        </p>
      </div>
    </Skeleton>
  );
}

function Measure({ measure }: { measure: Restriction }) {
  const values = [measureReasonLabels[measure.reason], measure.start, measure.basis];
  return (
    <section aria-labelledby="restricted-measure">
      <h2 id="restricted-measure" className="sr-only">
        {copy.content}
      </h2>
      <MeasureFacts facts={factLabels.map((label, at) => [label, values[at]])} />
    </section>
  );
}

function MeasureFacts({ facts }: { facts: readonly (readonly [ReactNode, ReactNode])[] }) {
  return (
    <dl className="flex flex-col gap-5.5 border-t border-stroke-subtle pt-7 text-body">
      {facts.map(([name, value], at) => (
        <div key={at} className="flex gap-4 sm:gap-6">
          <dt className="w-19 shrink-0 text-fg-quiet sm:w-30">{name}</dt>
          <dd className="min-w-0 flex-1 font-medium break-keep whitespace-pre-line">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// The measure's one appeal: the way to write it, or the inquiry of the one written with where it stands and what was
// decided on it. A measure that came from such a decision says that it takes none (IE-R9).
function Appeal({ measure: { id, appeal, fromAppeal } }: { measure: Restriction }) {
  const badge = appeal && badges[appeal.state];
  return (
    <section
      aria-labelledby="restricted-appeal"
      className={appeal ? 'border-t border-stroke-subtle pt-6' : ''}
    >
      <h2
        id="restricted-appeal"
        className={appeal ? 'pb-1 text-body-sm font-semibold text-fg-quiet' : 'sr-only'}
      >
        {appealCopy.title}
      </h2>
      {appeal && badge ? (
        <>
          {appeal.decision ? <AppealDecisionNotice outcome={appeal.decision} /> : null}
          <PlainList label={appealCopy.title}>
            <PlainRow
              href={serviceRoute(inquiryPath(appeal.inquiryId))}
              label={appealCopy.written}
              note={appealCopy.sent(appeal.sentAt)}
              value={<StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>}
            />
          </PlainList>
          {appeal.decision ? null : (
            <p className="text-body-sm break-keep text-fg-quiet">{copy.appeal[appeal.state]}</p>
          )}
        </>
      ) : fromAppeal ? (
        <p className="text-body-sm break-keep text-fg-quiet">{appealDecisionCopy.takesNone}</p>
      ) : (
        <div className="flex flex-col items-start gap-2.5">
          <Link
            href={serviceRoute(appealPath(id, 'SANCTION'))}
            className={`${tallPrimaryButton} sm:w-auto`}
          >
            {appealCopy.write}
          </Link>
          <AppealKnown>{copy.appeal.once}</AppealKnown>
        </div>
      )}
    </section>
  );
}

function Ways() {
  const { ways } = copy;
  return (
    <PlainSection id="restricted-ways" title={ways.title} titleHidden>
      <PlainList label={ways.title}>
        <PlainRow href={serviceRoute(servicePaths.inquiries)} label={ways.inquiries} />
        <PlainRow
          href={serviceRoute(inquiryFormPath({ category: 'PRIVACY_REQUEST' }))}
          label={ways.privacy}
        />
        <PlainRow href={serviceRoute(servicePaths.notices)} label={ways.notices} />
        <PlainRow href={serviceRoute(servicePaths.faq)} label={ways.faq} />
        <PlainRow
          href={serviceRoute(servicePaths.withdrawalRequest)}
          label={ways.withdraw}
          tone="danger"
        />
      </PlainList>
    </PlainSection>
  );
}
