import type { MeasuredRealtime, Notifications } from './realtime.mjs';

export interface MeasuredRequest {
  readonly at: number;
  readonly ms: number;
  readonly operation: string;
  readonly outcome: string;
  readonly phase?: string;
  readonly step?: string;
  readonly path?: string;
  readonly slot?: string;
}
export interface K6Output {
  readonly requests: readonly MeasuredRequest[];
  readonly events: readonly {
    readonly at: number;
    readonly operation: string;
    readonly outcome: string;
  }[];
  readonly codeWaits: readonly number[];
  readonly loginWaits: readonly number[];
  readonly dropped: number;
}
interface Window {
  readonly from: number;
  readonly to: number;
}
export interface OperationSummary {
  readonly count: number;
  readonly averageMs: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly outcomes: Readonly<Record<string, number>>;
}
/** 회원이 낸 줄. member와 connection은 회원의 번호와 그 회원의 몇 번째 연결인지다. */
export interface MemberOutput {
  readonly arrivals: readonly {
    readonly at: number;
    readonly ms: number;
    readonly member: string;
    readonly connection: string;
  }[];
  readonly connections: readonly {
    readonly at: number;
    readonly event: string;
    readonly reason: string;
    readonly member: string;
    readonly connection: string;
  }[];
}
export interface Statements {
  readonly before: readonly unknown[];
  readonly after: readonly unknown[];
}
export interface StatementCost {
  readonly calls: number;
  readonly totalMs: number;
  readonly heldSeconds: number;
}
export type Operations = Readonly<Record<string, OperationSummary | undefined>>;
export interface MeasuredStage {
  /** 회원이 있는 단계의 값. */
  readonly realtime?: MeasuredRealtime | null;
  readonly seconds: number;
  readonly operations: Operations;
  readonly events: Readonly<Record<string, Readonly<Record<string, number>> | undefined>>;
  readonly phases: Readonly<Record<string, Operations>>;
  readonly steps: readonly Operations[];
  readonly minutes: readonly { count: number; failed: number; p95Ms: number }[];
  readonly connections: readonly { at: number; busy: number; total: number }[];
  readonly share: Readonly<Record<string, number | null>>;
  readonly writes: readonly {
    readonly operation: string;
    readonly count: number;
    readonly p95Ms: number | null;
    readonly routeAverageMs: number | null;
    readonly apiAverageMs: number | null;
    readonly hashAverageMs: number | null;
    readonly apiP95BucketSeconds: number | null;
  }[];
  readonly conflicts: Readonly<Record<string, number | null>>;
  readonly validity: Readonly<Record<string, number | boolean | null>>;
  readonly memory: Readonly<Record<string, number | null>>;
  readonly host: Readonly<Record<string, number | null>>;
}

export function parseK6Lines(
  lines: AsyncIterable<string> | Iterable<string>,
): Promise<K6Output & MemberOutput>;
export function labelsOf(text: string): Readonly<Record<string, string>>;
export function seriesNames(api: Readonly<Record<string, number | null>>, name: string): string[];
export function statementCost(
  before: readonly unknown[],
  after: readonly unknown[],
  keep: (entry: { readonly query: string; readonly role?: string }) => boolean,
): StatementCost;
export function percentile(values: readonly number[], ratio: number): number | null;
export function seriesSum(
  api: Readonly<Record<string, number | null>>,
  name: string,
  keep?: (labels: Readonly<Record<string, string>>) => boolean,
): number;
export function seriesValue(
  api: Readonly<Record<string, number | null>>,
  name: string,
): number | null;
export function increase(
  samples: readonly unknown[],
  name: string,
  keep?: (labels: Readonly<Record<string, string>>) => boolean,
): number | null;
export function cpuPercentPeak(samples: readonly unknown[]): number | null;
export function dispatcherSeconds(
  before: readonly unknown[],
  after: readonly unknown[],
): number | null;
export function measureStage(input: {
  readonly window: Window;
  readonly k6: K6Output;
  readonly samples: readonly unknown[];
  readonly statements: Statements;
  readonly idleBusyAverage: number | null;
  readonly steps?: number;
  readonly realtimeSeconds?: number | null;
  readonly memberLimitsExpected?: boolean;
  readonly members?: number;
}): MeasuredStage;
export function idleBusyAverage(samples: readonly unknown[], window: Window): number | null;
export function readStage(directory: string): Promise<{
  readonly record: Readonly<Record<string, unknown>>;
  readonly k6: K6Output & MemberOutput;
  readonly samples: readonly unknown[];
  readonly statements: Statements;
  readonly notifications: Notifications | null;
}>;
