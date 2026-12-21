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
export type Operations = Readonly<Record<string, OperationSummary | undefined>>;
export interface MeasuredStage {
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

export function parseK6Lines(lines: AsyncIterable<string> | Iterable<string>): Promise<K6Output>;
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
  readonly statements: { readonly before: readonly unknown[]; readonly after: readonly unknown[] };
  readonly idleBusyAverage: number | null;
  readonly steps?: number;
}): MeasuredStage;
export function idleBusyAverage(samples: readonly unknown[], window: Window): number | null;
export function readStage(directory: string): Promise<{
  readonly record: Readonly<Record<string, unknown>>;
  readonly k6: K6Output;
  readonly samples: readonly unknown[];
  readonly statements: { readonly before: readonly unknown[]; readonly after: readonly unknown[] };
}>;
