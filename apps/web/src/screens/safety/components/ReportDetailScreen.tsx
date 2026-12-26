'use client';

import { Check } from 'lucide-react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import {
  Bar,
  LoadStatus,
  Skeleton,
  Spot,
  StatusBadge,
  useFirstReading,
} from '@/screens/ui/feedback';
import { Callout, type AuthPalette } from '@/screens/ui/form';
import { PageSection } from '@/screens/ui/frame';
import { isReading } from '@/screens/ui/model/loadState';
import { reportAppealPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, crumbs, serviceRoute } from '@/screens/ui/nav';
import {
  appealCopy,
  recordsCopy,
  reportDetailCopy,
  reportReasonLabels,
  reportStageLabels,
  reportTargetLabels,
  reportTitle,
} from '../model/safetyCopy';
import type { RecordRead, ReportDetail, ReportRow } from '../model/safetyRows';
import { AppealPart, Facts, FactsSkeleton, RecordMissing, toSentAppeal } from './RecordParts';
import { stageTones } from './RecordsScreen';

const stageOrder: readonly ReportRow['stage'][] = ['RECEIVED', 'IN_REVIEW', 'RESOLVED'];

// One report the member made (/account/records/reports/[id], Owner OUX-Q25), where its row and its notifications
// open. Its stages stand on top with the day each began; a resolved report tells the coarse result only, never who
// was limited, how or for how long (docs/policies/incident-enforcement.md 신고자 결과 알림), and leads to an appeal
// against it (APPEAL with REPORT_RESULT) or to the appeal already written. What the member sent closes the page. A
// report the member cannot see reads as not found.
export function ReportDetailScreen({
  report,
  unreadCount,
  onRetry,
  palette = 'auto',
}: {
  report: RecordRead<ReportDetail>;
  unreadCount: number;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const copy = reportDetailCopy;
  const detail = report.status === 'ready' ? report.value : null;
  const first = useFirstReading(isReading(report.status));
  return (
    <ActivityPage
      current="records"
      viewer={{ signedIn: true, unreadCount }}
      homeHref={AUTH_ARRIVAL_PATH}
      back={[crumbs.me, { href: serviceRoute(servicePaths.records), label: copy.back }]}
      palette={palette}
      title={
        detail
          ? reportTitle(detail.targetType, detail.targetLabel)
          : report.status === 'missing'
            ? copy.missing.title
            : copy.name
      }
      reading={first}
      description={
        detail ? (
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={stageTones[detail.stage]}>
              {reportStageLabels[detail.stage]}
            </StatusBadge>
            <span>
              {reportReasonLabels[detail.reason]} · {recordsCopy.received(detail.receivedAt)}
            </span>
          </span>
        ) : undefined
      }
    >
      <LoadStatus
        status={report.status}
        copy={copy.load}
        missing={copy.missing.title}
        onRetry={onRetry}
      >
        <PartsReading />
      </LoadStatus>
      {report.status === 'missing' ? (
        <RecordMissing copy={copy.missing} />
      ) : report.status === 'ready' ? (
        <Parts report={report.value} />
      ) : null}
    </ActivityPage>
  );
}

// The page's parts while the report is read: their names, with the boxes of the steps and of what was sent blank.
function PartsReading() {
  const copy = reportDetailCopy;
  return (
    <div className="flex flex-col gap-6">
      <PageSection title={copy.stages}>
        <Skeleton className="flex flex-col rounded-panel border border-stroke-subtle bg-layer-default p-4">
          {stageOrder.map((stage, at) => (
            <div key={stage} className="flex gap-3 pb-5 last:pb-0">
              <Spot className="size-6" />
              <span className="flex flex-col gap-0.5 pt-0.5">
                <span className="flex gap-2 text-body-sm">
                  <Bar className="w-20" />
                  {at === 0 ? (
                    <span className="invisible">
                      <StatusBadge tone="brand">{copy.stageNow}</StatusBadge>
                    </span>
                  ) : null}
                </span>
                <span className="text-label">
                  <Bar className="w-28" />
                </span>
              </span>
            </div>
          ))}
        </Skeleton>
      </PageSection>
      <PageSection title={copy.sent}>
        <FactsSkeleton
          labels={[
            copy.target,
            copy.reason,
            copy.detail,
            copy.attachments,
            copy.block,
            copy.season,
          ]}
        />
      </PageSection>
    </div>
  );
}

function Parts({ report }: { report: ReportDetail }) {
  const copy = reportDetailCopy;
  const result = report.stage === 'RESOLVED' ? report.result : null;
  return (
    <>
      <PageSection title={copy.stages}>
        <Stages report={report} />
      </PageSection>
      {result ? (
        <>
          <PageSection title={copy.result}>
            <Callout
              tone="info"
              title={copy.results[result].title}
              detail={copy.results[result].detail}
            />
          </PageSection>
          <AppealPart
            appeal={toSentAppeal(report.appeal)}
            line={appealCopy.answered}
            href={reportAppealPath(report.id)}
          />
        </>
      ) : null}
      <PageSection title={copy.sent}>
        <Facts
          facts={[
            {
              label: copy.target,
              value: `${reportTargetLabels[report.targetType]} · ${report.targetLabel}`,
            },
            { label: copy.reason, value: reportReasonLabels[report.reason] },
            {
              label: copy.detail,
              value: report.detail ?? copy.noDetail,
              muted: report.detail === null,
            },
            {
              label: copy.attachments,
              value: copy.attachmentCount(report.attachmentCount),
              muted: report.attachmentCount === 0,
            },
            { label: copy.block, value: copy.blocks[report.block], muted: report.block === 'none' },
            { label: copy.season, value: report.seasonLabel ?? recordsCopy.noSeason },
          ]}
        />
      </PageSection>
    </>
  );
}

// The three stages in order, as steps: a reached stage is filled with the day it began, the stage now is marked (and
// read as the current step), a stage not reached yet says so. A report resolved without a review has no review step.
function Stages({ report }: { report: ReportDetail }) {
  const copy = reportDetailCopy;
  const steps = stageOrder.filter(
    (stage, index) => report.stages[stage] !== null || index > stageOrder.indexOf(report.stage),
  );
  return (
    <ol className="flex flex-col rounded-panel border border-stroke-subtle bg-layer-default p-4">
      {steps.map((stage, index) => {
        const at = report.stages[stage];
        const now = stage === report.stage;
        const next = steps[index + 1];
        return (
          <li
            key={stage}
            aria-current={now ? 'step' : undefined}
            className="relative flex gap-3 pb-5 last:pb-0"
          >
            {next ? (
              <span
                aria-hidden="true"
                className={`absolute top-7 bottom-1 left-3 w-px -translate-x-1/2 ${
                  report.stages[next] !== null ? 'bg-brand-solid' : 'bg-stroke-subtle'
                }`}
              />
            ) : null}
            <span
              aria-hidden="true"
              className={`flex size-6 shrink-0 items-center justify-center rounded-full border ${
                at !== null
                  ? 'border-brand-solid bg-brand-solid text-fg-on-brand'
                  : 'border-stroke-neutral bg-layer-default'
              }`}
            >
              {at !== null ? <Check className="size-3.5" strokeWidth={3} /> : null}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5 pt-0.5">
              <span className="flex flex-wrap items-center gap-2 text-body-sm font-medium text-fg-neutral">
                {reportStageLabels[stage]}
                {now ? <StatusBadge tone="brand">{copy.stageNow}</StatusBadge> : null}
              </span>
              <span className="text-label text-fg-muted">{at ?? copy.stageWaiting}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
