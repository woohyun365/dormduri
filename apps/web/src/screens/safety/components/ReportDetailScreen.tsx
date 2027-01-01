'use client';

import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { Bar, LoadStatus, Skeleton, Spot, useFirstReading, WordsBar } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { phaseOf } from '@/screens/ui/model/loadState';
import {
  reportedMember,
  reportReasonLabels,
  reportTargetLabels,
} from '@/screens/ui/model/reportNames';
import { reportAppealPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, crumbs, serviceRoute } from '@/screens/ui/nav';
import { reportPageTitle } from '../model/recordNames';
import { appealCopy, recordsCopy, reportDetailCopy, reportStageLabels } from '../model/safetyCopy';
import type { RecordRead, ReportDetail, ReportRow } from '../model/safetyRows';
import {
  AppealPart,
  Facts,
  FactsSkeleton,
  RecordMissing,
  RecordPart,
  toSentAppeal,
} from './RecordParts';

const stageOrder: readonly ReportRow['stage'][] = ['RECEIVED', 'IN_REVIEW', 'RESOLVED'];

// One report the member made (/account/records/reports/[id], Owner OUX-Q25), where its row and its notifications
// open. It names whom the member reported. Its stages stand on top with the day each began; a resolved report tells the
// coarse result only, never which measure the reported member got or for how long
// (docs/policies/incident-enforcement.md 신고인 고지), and leads to an appeal against it (APPEAL with REPORT_RESULT) or to
// the appeal already written. What the member sent closes the page. A report the member cannot see reads as not found.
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
  const first = useFirstReading(report.status === 'loading');
  return (
    <ActivityPage
      current="records"
      viewer={{ signedIn: true, unreadCount }}
      homeHref={AUTH_ARRIVAL_PATH}
      back={[crumbs.support, { href: serviceRoute(servicePaths.records), label: copy.back }]}
      palette={palette}
      title={
        detail
          ? reportPageTitle(detail)
          : report.status === 'missing'
            ? copy.missing.title
            : copy.name
      }
      reading={first}
      description={
        detail
          ? `${reportReasonLabels[detail.reason]} · ${recordsCopy.received(detail.receivedAt)}`
          : undefined
      }
    >
      <LoadStatus
        status={phaseOf(report)}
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

// The page's parts while the report is read: its steps and what was sent, blank.
function PartsReading() {
  const copy = reportDetailCopy;
  return (
    <div className="flex flex-col gap-6">
      <div className="@container">
        <Skeleton className="flex pb-2 cramped:flex-col cramped:gap-4">
          {stageOrder.map((stage) => (
            <div key={stage} className="flex min-w-0 flex-1 flex-col gap-2.5">
              <Spot className="size-3" />
              <span className="flex flex-col">
                <span className="text-body">
                  <Bar className="w-16" />
                </span>
                <span className="text-body-sm">
                  <Bar className="w-14" />
                </span>
              </span>
            </div>
          ))}
        </Skeleton>
      </div>
      <RecordPart>
        {/* Blank with its facts: a result, which only the read knows of, comes over it and would push the name down. */}
        <Skeleton className="text-title-3">
          <WordsBar of={copy.sent} />
        </Skeleton>
        <FactsSkeleton labels={[copy.target, copy.reason, copy.detail]} />
      </RecordPart>
    </div>
  );
}

function Parts({ report }: { report: ReportDetail }) {
  const copy = reportDetailCopy;
  const result = report.stage === 'RESOLVED' ? report.result : null;
  return (
    <>
      <Stages report={report} />
      {result ? (
        <RecordPart>
          <h2 className="text-title-3 font-bold break-keep">{copy.results[result].title}</h2>
          <p className="text-body break-keep text-fg-quiet">{copy.results[result].detail}</p>
          <AppealPart
            appeal={toSentAppeal(report.appeal)}
            line={appealCopy.answered}
            href={reportAppealPath(report.id)}
          />
        </RecordPart>
      ) : null}
      <RecordPart>
        <h2 className="text-title-3 font-bold">{copy.sent}</h2>
        <Facts
          facts={[
            {
              label: copy.target,
              value: `${reportTargetLabels[report.targetType]} · ${reportedMember(report)}`,
            },
            { label: copy.reason, value: reportReasonLabels[report.reason] },
            {
              label: copy.detail,
              value: report.detail ?? copy.noDetail,
              muted: report.detail === null,
            },
            // Only a block that was asked for, as this is the one place that says it was not done.
            ...(report.block === 'none'
              ? []
              : [{ label: copy.block, value: copy.blocks[report.block] }]),
          ]}
        />
      </RecordPart>
    </>
  );
}

// The three stages in one line, as steps: a reached stage is filled with the day it began, the stage now is bold (and
// read as the current step), a stage not reached yet says so. A report resolved without a review has no review step.
// Where large text leaves no room the steps stand under each other.
function Stages({ report }: { report: ReportDetail }) {
  const copy = reportDetailCopy;
  const steps = stageOrder.filter(
    (stage, index) => report.stages[stage] !== null || index > stageOrder.indexOf(report.stage),
  );
  return (
    <section className="@container pb-2">
      <h2 className="sr-only">{copy.stages}</h2>
      <ol className="flex cramped:flex-col cramped:gap-4">
        {steps.map((stage, index) => {
          const at = report.stages[stage];
          const now = stage === report.stage;
          const next = steps[index + 1];
          return (
            <li
              key={stage}
              aria-current={now ? 'step' : undefined}
              className="flex min-w-0 flex-1 flex-col gap-2.5"
            >
              <span aria-hidden="true" className="flex items-center">
                <span
                  className={`size-3 shrink-0 rounded-full border-2 ${
                    at !== null
                      ? 'border-brand-solid bg-brand-solid'
                      : 'border-stroke-neutral bg-layer-plain'
                  }`}
                />
                {next ? (
                  <span
                    className={`h-0.5 flex-1 cramped:hidden ${
                      report.stages[next] !== null ? 'bg-brand-solid' : 'bg-stroke-subtle'
                    }`}
                  />
                ) : null}
              </span>
              <span className="flex flex-col pr-2">
                <span
                  className={`text-body ${now ? 'font-bold' : at !== null ? 'font-medium' : 'text-fg-quiet'}`}
                >
                  {reportStageLabels[stage]}
                </span>
                <span className="text-body-sm text-fg-quiet">{at ?? copy.stageWaiting}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
