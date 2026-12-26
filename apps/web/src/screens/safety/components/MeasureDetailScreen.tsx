'use client';

import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { LoadStatus, StatusBadge, useFirstReading } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { PageSection } from '@/screens/ui/frame';
import { isReading } from '@/screens/ui/model/loadState';
import { appealPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, crumbs, serviceRoute, type RestrictedBar } from '@/screens/ui/nav';
import { measureAppealKind } from '../model/safetyAnswers';
import {
  appealCopy,
  closureLine,
  measureDetailCopy,
  measureLabels,
  measureReasonLabels,
  recordsCopy,
} from '../model/safetyCopy';
import type { MeasureDetail, RecordRead } from '../model/safetyRows';
import { AppealPart, Facts, FactsSkeleton, RecordMissing, toSentAppeal } from './RecordParts';
import { measurePeriod, measureState } from './RecordsScreen';

// One measure on the member (/account/records/measures/[id], Owner OUX-Q27), where its row and its notification open.
// It shows what the measure limits, why, for how long and the policy it rests on, and nothing of the reporter, the
// report's words or how the measure was weighed (docs/policies/incident-enforcement.md 상세/Support). The appeal is
// here: the appeal written as an inquiry with its state, or the way to write one. A measure the member cannot see
// reads as not found.
export function MeasureDetailScreen({
  measure,
  unreadCount,
  restricted,
  onRetry,
  palette = 'auto',
}: {
  measure: RecordRead<MeasureDetail>;
  unreadCount: number;
  /** The bar of a suspended or banned member, whose page keeps to the restriction's frame. */
  restricted?: RestrictedBar;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const copy = measureDetailCopy;
  const detail = measure.status === 'ready' ? measure.value : null;
  const first = useFirstReading(isReading(measure.status));
  return (
    <ActivityPage
      current="records"
      viewer={{ signedIn: true, unreadCount, restricted }}
      homeHref={AUTH_ARRIVAL_PATH}
      back={[crumbs.me, { href: serviceRoute(servicePaths.records), label: copy.back }]}
      palette={palette}
      title={
        detail
          ? measureLabels[detail.action]
          : measure.status === 'missing'
            ? copy.missing.title
            : copy.name
      }
      reading={first}
      description={
        detail ? (
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={detail.active ? 'caution' : 'neutral'}>
              {measureState(detail)}
            </StatusBadge>
            <span>{measurePeriod(detail)}</span>
          </span>
        ) : undefined
      }
    >
      <LoadStatus
        status={measure.status}
        copy={copy.load}
        missing={copy.missing.title}
        onRetry={onRetry}
      >
        <PageSection title={copy.content}>
          <FactsSkeleton labels={[copy.reason, copy.scope, copy.period, copy.season, copy.basis]} />
        </PageSection>
      </LoadStatus>
      {measure.status === 'missing' ? (
        <RecordMissing copy={copy.missing} />
      ) : measure.status === 'ready' ? (
        <Parts measure={measure.value} />
      ) : null}
    </ActivityPage>
  );
}

function Parts({ measure }: { measure: MeasureDetail }) {
  const copy = measureDetailCopy;
  return (
    <>
      <PageSection title={copy.content}>
        <Facts
          facts={[
            ...(measure.closure
              ? [{ label: copy.closure, value: closureLine(measure.action, measure.closure) }]
              : []),
            { label: copy.reason, value: measureReasonLabels[measure.reason] },
            { label: copy.scope, value: measure.scopeLabel },
            { label: copy.period, value: measurePeriod(measure) },
            { label: copy.season, value: measure.seasonLabel ?? recordsCopy.noSeason },
            { label: copy.basis, value: measure.basis },
          ]}
        />
      </PageSection>
      {measure.closure && !measure.appeal ? null : (
        <AppealPart
          appeal={toSentAppeal(measure.appeal)}
          takesNone={measure.fromAppeal}
          line={appealCopy.once}
          href={appealPath(measure.id, measureAppealKind(measure.action))}
        />
      )}
    </>
  );
}
