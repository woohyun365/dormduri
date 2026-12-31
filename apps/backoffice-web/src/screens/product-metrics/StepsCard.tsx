import type { ProductMetricsResponse } from '@repo/product-metrics-contract';
import { Card } from '@/ui/Card';
import { ShareBar } from '@/ui/chart/ShareBar';
import { EmptyPlot } from './MetricParts';
import { count, METRIC_TEXT, NO_COUNTED_DAY, percent, TOO_FEW } from './metric-text';
import { nothingCounted } from './metric-tiles';

/** The steps from a visit to a signup. Each share is of the step before it. */
export function StepsCard({ report }: { readonly report: ProductMetricsResponse }) {
  const { visited, signupOpened, schoolEmailVerified, signedUp } = report.steps;
  const steps = [
    { name: METRIC_TEXT.visited.name, value: visited, unit: '번' },
    { name: METRIC_TEXT.signup_opened.name, value: signupOpened, unit: '번' },
    { name: METRIC_TEXT.school_email_verified.name, value: schoolEmailVerified, unit: '번' },
    { name: METRIC_TEXT.signed_up.name, value: signedUp, unit: '명' },
  ];
  const most = Math.max(...steps.map(({ value }) => value));
  return (
    <Card
      id="steps"
      title="방문에서 가입까지"
      className="xl:col-span-2"
      action={<EveryCampus report={report} />}
    >
      {most > 0 ? (
        <ol className="flex flex-1 flex-col justify-between gap-4">
          {steps.map((step, index) => (
            <li key={step.name} className="flex flex-col gap-1.5">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-body">
                <span className="text-fg-label">{step.name}</span>
                <span className="whitespace-nowrap tabular-nums">
                  <strong className="text-fg-neutral">{count(step.value, step.unit)}</strong>
                  <span className="text-fg-muted">
                    {ofStepBefore(step.value, steps[index - 1]?.value)}
                  </span>
                </span>
              </p>
              <ShareBar value={step.value} most={most} />
            </li>
          ))}
        </ol>
      ) : (
        <EmptyPlot>{nothingCounted(report) ? NO_COUNTED_DAY : '아직 방문이 없습니다.'}</EmptyPlot>
      )}
    </Card>
  );
}

function ofStepBefore(value: number, before: number | undefined): string {
  if (before === undefined) return '';
  const rate = percent(value, before);
  if (rate !== null) return ` · 앞 단계의 ${rate}`;
  // A step can count more than the one before it: a browser that refuses cookies has no visit.
  return value > before ? '' : ` · ${TOO_FEW}`;
}

/** Says that the chosen campus does not change the numbers of a card. */
export function EveryCampus({ report }: { readonly report: ProductMetricsResponse }) {
  return report.campus === null ? null : (
    <span className="text-label text-fg-muted">전체 캠퍼스</span>
  );
}
