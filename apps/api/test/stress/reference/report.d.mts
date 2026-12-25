import type { K6Output, MeasuredStage, MemberOutput, Statements } from './measure.mjs';
import type { Notifications } from './realtime.mjs';

export interface ReportStage {
  readonly record: Readonly<Record<string, unknown>> & {
    readonly id: string;
    readonly stage: string;
    readonly from: string;
    readonly to: string;
  };
  readonly measured: MeasuredStage;
}
export interface AwsMetrics {
  readonly series: readonly {
    readonly target: string;
    readonly metric: string;
    readonly period: number;
    readonly points: readonly { readonly at: string; readonly value: number }[];
  }[];
}
export interface Finding {
  readonly id: string;
  readonly name: string;
  readonly ask: boolean | null;
  readonly value: string;
}
export interface Report {
  readonly stages: readonly {
    readonly id: string;
    readonly stage: string;
    readonly invalid: readonly string[];
    readonly verdicts: Readonly<
      Record<string, { readonly verdict: string; readonly note: string }>
    >;
    readonly needsComparison: boolean;
    readonly resources: Readonly<Record<string, number | null>>;
  }[];
  readonly criteria: Readonly<
    Record<string, { readonly verdict: string; readonly needsAnother: boolean }>
  >;
  readonly findings: readonly Finding[];
}
export function measureRun(
  run: {
    readonly record: Readonly<Record<string, unknown>> & {
      readonly stage: string;
      readonly from: string;
      readonly to: string;
    };
    readonly k6: K6Output & MemberOutput;
    readonly samples: readonly unknown[];
    readonly statements: Statements;
    readonly notifications: Notifications | null;
  },
  idleBusyAverage: number | null,
): MeasuredStage;
export function buildReport(stages: readonly ReportStage[], aws: AwsMetrics | null): Report;
export function renderReport(report: Report): string;
