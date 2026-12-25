import type { K6Output, MemberOutput, StatementCost, Statements } from './measure.mjs';

interface Delays {
  readonly count: number;
  readonly p95Ms: number | null;
  readonly maxMs: number | null;
  readonly late: number;
}
export interface Instance {
  readonly container: number;
  /** API가 세는 pool 전부의 연결(runtime과 retention worker). */
  readonly poolMax: number | null;
  readonly listenMax: number | null;
  readonly connectedMax: number | null;
}
type Counts = Readonly<Record<string, number>>;
type NotifyCost = Pick<StatementCost, 'calls' | 'totalMs'>;
export interface RolloutTimes {
  readonly switchStartedAt?: string;
  readonly switchedAt?: string;
  readonly stopStartedAt?: string;
  readonly stoppedAt?: string;
  readonly problem?: string;
}
export interface Notifications {
  readonly written: Counts;
  readonly failed: number;
  /** 참조 host의 시계가 부하 host보다 앞선 시간. 도착 지연은 이만큼 짧게 보인다. */
  readonly clock: { readonly beforeMs: number | null; readonly afterMs: number | null };
}
export interface MeasuredRealtime {
  readonly members: number;
  readonly connectedAverage: number | null;
  readonly connectedLeast: number | null;
  readonly shortSampleRatio: number | null;
  readonly writtenRatio: number | null;
  readonly connectionProblems: number;
  readonly failures: Counts;
  readonly losses: Counts;
  readonly closes: Counts | null;
  readonly rejections: Counts | null;
  readonly arrivals: {
    readonly written: number | null;
    readonly received: number;
    readonly p50Ms: number | null;
    readonly p95Ms: number | null;
    readonly maxMs: number | null;
    readonly late: number;
    readonly overSecond: number;
    readonly overSecondRatio: number | null;
  };
  readonly clock: Notifications['clock'] | null;
  readonly notifyQueueMax: number | null;
  readonly notifies: Readonly<Record<'written' | 'signals' | 'adapter', NotifyCost>> | null;
  readonly instances: readonly Instance[];
  readonly recheck: {
    readonly count: number;
    readonly averageMs: number;
    readonly p95BucketSeconds: number | null;
  } | null;
  readonly heldSeconds: number | null;
  readonly overlap: {
    readonly seconds: number;
    readonly viaOldApi: Delays;
    readonly viaNewApi: Delays;
    readonly instances: readonly Instance[];
    readonly runtimeRoleMax: number | null;
  } | null;
  readonly reconnect: {
    readonly lost: number;
    readonly tickets: { readonly count: number; readonly blocked: number };
    readonly attempts: { readonly count: number; readonly blocked: number };
    readonly reasons: Counts;
    readonly reconnected: number;
    readonly allReconnectedSeconds: number | null;
    readonly gaveUp: number;
    readonly list: {
      readonly count: number;
      readonly okRatio: number | null;
      readonly p95Ms: number | null;
    };
  } | null;
}

export function measureRealtime(input: {
  readonly members: number;
  readonly pace: { readonly loginsPerSecond: number; readonly notificationSeconds: number };
  readonly startedAt: number;
  readonly window: { readonly from: number; readonly to: number };
  readonly k6: Pick<K6Output, 'requests'> & MemberOutput;
  readonly samples: readonly unknown[];
  readonly statements: Statements;
  readonly notifications: Notifications | null;
  readonly rollout?: RolloutTimes;
}): MeasuredRealtime;
export function lightMixReasons(
  input: Pick<MeasuredRealtime, 'shortSampleRatio' | 'writtenRatio' | 'connectionProblems'>,
): string[];
