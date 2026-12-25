'use client';

import {
  CircleHelp,
  LogOut,
  Megaphone,
  MessageSquareText,
  MessagesSquare,
  ShieldAlert,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { primaryButton } from '@/screens/ui/controls/buttons';
import {
  Bar,
  LoadStatus,
  StatusBadge,
  useFirstReading,
  type BadgeTone,
} from '@/screens/ui/feedback';
import { FormMessage, type AuthPalette } from '@/screens/ui/form';
import { PageSection } from '@/screens/ui/frame';
import { ItemList, ItemRow, ListSkeleton } from '@/screens/ui/list';
import { isReading, type LoadState } from '@/screens/ui/model/loadState';
import {
  appealPath,
  inquiryPath,
  measurePath,
  servicePaths,
} from '@/screens/ui/model/servicePaths';
import { RestrictedPage, serviceRoute, type RestrictedBar } from '@/screens/ui/nav';
import { AppealDecisionNotice, inquiryFormPath } from '@/screens/support';
import { restrictedCopy as copy } from '../model/restrictedCopy';
import type { Restriction, RestrictionAppealState, RestrictionSummary } from '../model/restriction';
import { measureLabels, measureReasonLabels } from '../model/safetyCopy';
import type { MeasureRow } from '../model/safetyRows';
import { AppealTakesNone, Facts, FactsReading, FactsSkeleton } from './RecordParts';

const badges: Record<RestrictionAppealState, { tone: BadgeTone; label: string }> = {
  reviewing: { tone: 'brand', label: copy.appeal.reviewingBadge },
  asked: { tone: 'caution', label: copy.appeal.askedBadge },
  reviewed: { tone: 'neutral', label: copy.appeal.reviewedBadge },
};

// The one page a suspended or banned member lands on (/restricted, docs/policies/authentication.md AU-R164): until
// when, what the measure is and why, its one appeal, the other measures in force and the ways that stay open. The title
// and the end come from the session, so they stand while the measure is read and when it cannot be. Nothing of the
// reporter, the report or how the measure was weighed is here (docs/policies/incident-enforcement.md).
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
  const held = useFirstReading(restriction.status);
  const measure = restriction.status === 'ready' ? restriction.value : null;
  const shown = measure ?? summary;
  const banned = shown?.kind === 'PERMANENT_BAN';
  const words = banned ? copy.banned : copy.suspended;
  return (
    <RestrictedPage
      bar={bar}
      back={false}
      palette={palette}
      title={shown ? words.title : copy.loadingTitle}
      reading={!shown && isReading(restriction.status)}
      description={
        shown ? (
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="caution">
              {banned ? copy.badge.banned : copy.badge.suspended}
            </StatusBadge>
            {banned ? null : (
              <span>{shown.end ? copy.suspended.until(shown.end) : copy.suspended.openEnded}</span>
            )}
          </span>
        ) : undefined
      }
    >
      {shown ? (
        <p className="text-body-sm break-keep text-fg-muted">{words.detail}</p>
      ) : isReading(restriction.status) ? (
        <div className="text-body-sm">
          <Bar className="w-72" />
        </div>
      ) : null}
      <LoadStatus
        // No measure to show says so in its own alert.
        status={restriction.status === 'ready' && !measure ? 'missing' : restriction.status}
        copy={copy.load}
        onRetry={onRetry}
      >
        {shown ? <MeasureReading banned={banned} /> : <FactsSkeleton rows={5} heading />}
      </LoadStatus>
      {measure ? (
        <>
          <Measure measure={measure} />
          <Appeal measure={measure} />
          <Others rows={measure.others} />
        </>
      ) : restriction.status === 'ready' ? (
        <FormMessage detail={copy.unknown.detail}>{copy.unknown.title}</FormMessage>
      ) : null}
      {/* They stand under the measure, so they wait for it, but not for a read that runs long or runs again. */}
      {shown && !held ? <Ways /> : null}
    </RestrictedPage>
  );
}

// The measure and its appeal while they are read, once the session said which restriction it is. The appeal's name is a
// bar: it stands under facts whose length only the read tells.
function MeasureReading({ banned }: { banned: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      <PageSection title={copy.content}>
        <FactsReading
          labels={[copy.kind, copy.reason, copy.start, ...(banned ? [] : [copy.end]), copy.basis]}
        />
      </PageSection>
      <ListSkeleton heading rows={1} icon={MessageSquareText} meta trailing />
    </div>
  );
}

function Measure({ measure }: { measure: Restriction }) {
  return (
    <PageSection title={copy.content}>
      <Facts
        facts={[
          { label: copy.kind, value: measureLabels[measure.kind] },
          { label: copy.reason, value: measureReasonLabels[measure.reason] },
          { label: copy.start, value: measure.start },
          ...(measure.kind === 'PERMANENT_BAN'
            ? []
            : [{ label: copy.end, value: measure.end ?? copy.noEnd }]),
          { label: copy.basis, value: measure.basis },
        ]}
      />
    </PageSection>
  );
}

// The one appeal of the measure (IE-R9): the way to write it, or the appeal written with where it stands or what was
// decided. A measure that came from such a decision takes none.
function Appeal({ measure }: { measure: Restriction }) {
  const words = copy.appeal;
  const { appeal } = measure;
  if (!appeal && measure.fromAppeal) {
    return (
      <PageSection title={words.title}>
        <AppealTakesNone />
      </PageSection>
    );
  }
  if (!appeal) {
    return (
      <PageSection title={words.title}>
        <div className="flex flex-col gap-3 rounded-panel border border-stroke-subtle bg-layer-default p-4">
          <p className="text-body-sm break-keep">{words.once}</p>
          <Link href={serviceRoute(appealPath(measure.id, 'SANCTION'))} className={primaryButton}>
            {words.action}
          </Link>
        </div>
      </PageSection>
    );
  }
  const badge = badges[appeal.state];
  return (
    <PageSection title={words.title}>
      <div className="flex flex-col gap-2">
        {appeal.decision ? <AppealDecisionNotice outcome={appeal.decision} /> : null}
        <ItemList label={words.title}>
          <ItemRow
            href={serviceRoute(inquiryPath(appeal.inquiryId))}
            icon={MessageSquareText}
            title={words.written}
            meta={words.sent(appeal.sentAt)}
            trailing={<StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>}
          />
        </ItemList>
        {appeal.decision ? null : <p className="text-label text-fg-muted">{words[appeal.state]}</p>}
      </div>
    </PageSection>
  );
}

function Others({ rows }: { rows: readonly MeasureRow[] }) {
  if (rows.length === 0) return null;
  return (
    <PageSection title={copy.others}>
      <ItemList label={copy.others}>
        {rows.map((row) => (
          <ItemRow
            key={row.id}
            href={serviceRoute(measurePath(row.id))}
            icon={ShieldAlert}
            title={measureLabels[row.action]}
            description={measureReasonLabels[row.reason]}
          />
        ))}
      </ItemList>
    </PageSection>
  );
}

function Ways() {
  const { ways } = copy;
  return (
    <PageSection title={ways.title}>
      <ItemList label={ways.title}>
        <ItemRow
          href={serviceRoute(servicePaths.inquiries)}
          icon={MessagesSquare}
          title={ways.inquiries}
        />
        <ItemRow
          href={serviceRoute(inquiryFormPath({ category: 'PRIVACY_REQUEST' }))}
          icon={UserRound}
          title={ways.privacy}
        />
        <ItemRow
          href={serviceRoute(servicePaths.withdrawalRequest)}
          icon={LogOut}
          title={ways.withdraw}
        />
        <ItemRow href={serviceRoute(servicePaths.notices)} icon={Megaphone} title={ways.notices} />
        <ItemRow href={serviceRoute(servicePaths.faq)} icon={CircleHelp} title={ways.faq} />
      </ItemList>
    </PageSection>
  );
}
