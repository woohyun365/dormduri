'use client';

import { LoadStatus, useFirstReading } from '@/screens/ui/feedback';
import { PaneTitle, RecordPane } from '@/screens/ui/frame';
import { appealPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { crumbs, serviceRoute, toRestriction } from '@/screens/ui/nav';
import { measureAppealKind } from '../model/safetyAnswers';
import {
  appealCopy,
  closureLine,
  measureBasisLabels,
  measureDetailCopy,
  measureLabels,
  measureReasonLabels,
  measureScope,
} from '../model/safetyCopy';
import type { MeasureDetail, RecordRead } from '../model/safetyRows';
import {
  AppealPart,
  Facts,
  FactsSkeleton,
  RecordMissing,
  RecordPart,
  toSentAppeal,
} from './RecordParts';
import { measurePeriod, MeasureState } from './RecordsScreen';

// One measure on the member (/account/records/measures/[id], Owner OUX-Q27), where its row and its notification open.
// Under its name stands when it ends. It shows what the measure limits, why, for how long and the policy it rests on, and nothing of the reporter, the
// report's words or how the measure was weighed (docs/policies/incident-enforcement.md 상세/Support). The appeal is
// here: the appeal written as an inquiry with its state, or the way to write one. A measure the member cannot see
// reads as not found. It stands in the page of the member's records (RecordsScreen), from lg beside them.
export function MeasureDetailScreen({
  measure,
  restricted = false,
  onRetry,
}: {
  measure: RecordRead<MeasureDetail>;
  /** Of a suspended or banned member, whose pages are under the restriction's. */
  restricted?: boolean;
  onRetry?: () => void;
}) {
  const copy = measureDetailCopy;
  const detail = measure.status === 'ready' ? measure.value : null;
  const first = useFirstReading(measure.status === 'loading');
  return (
    <RecordPane name={copy.name}>
      <PaneTitle
        look="page"
        trail={
          restricted
            ? toRestriction
            : [crumbs.support, { href: serviceRoute(servicePaths.records), label: copy.back }]
        }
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
            <>
              <MeasureState measure={detail} /> ·{' '}
              {detail.active && detail.end ? copy.ends(detail.end) : measurePeriod(detail)}
            </>
          ) : undefined
        }
      />
      <LoadStatus
        status={measure.status}
        copy={copy.load}
        missing={copy.missing.title}
        onRetry={onRetry}
      >
        <RecordPart>
          <FactsSkeleton labels={[copy.reason, copy.scope, copy.period, copy.basis]} />
        </RecordPart>
      </LoadStatus>
      {measure.status === 'missing' ? (
        <RecordMissing copy={copy.missing} />
      ) : measure.status === 'ready' ? (
        <Parts measure={measure.value} />
      ) : null}
    </RecordPane>
  );
}

function Parts({ measure }: { measure: MeasureDetail }) {
  const copy = measureDetailCopy;
  return (
    <>
      <RecordPart>
        <h2 className="sr-only">{copy.content}</h2>
        {/* Alone in its box, so the first fact stands as near the line as in a part with a title. */}
        <div>
          <Facts
            facts={[
              ...(measure.closure
                ? [{ label: copy.closure, value: closureLine(measure.action, measure.closure) }]
                : []),
              { label: copy.reason, value: measureReasonLabels[measure.reason] },
              { label: copy.scope, value: measureScope(measure.scope, measure.season) },
              { label: copy.period, value: measurePeriod(measure) },
              { label: copy.basis, value: measureBasisLabels[measure.basis] },
            ]}
          />
        </div>
      </RecordPart>
      {measure.closure && !measure.appeal ? null : (
        <RecordPart>
          <AppealPart
            heading="h2"
            appeal={toSentAppeal(measure.appeal)}
            takesNone={measure.fromAppeal}
            line={appealCopy.once}
            href={appealPath(measure.id, measureAppealKind(measure.action))}
          />
        </RecordPart>
      )}
    </>
  );
}
