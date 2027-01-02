export type Verdict = '걸림' | '안 걸림' | '못 잼';
export type DatabaseShare = '절반 이상' | '절반 미만' | '모름';
export interface Judgement {
  readonly verdict: Verdict;
  readonly value: unknown;
  readonly note: string;
}
interface MetricWindow {
  readonly points: readonly { readonly at: string; readonly value: number }[];
  readonly from: string;
  readonly to: string;
}
export interface MinuteValue {
  readonly count: number;
  readonly failed: number;
  readonly p95Ms: number;
}

export function judgeCpu(input: MetricWindow): Judgement;
export function judgeCredit(input: MetricWindow): Judgement;
export function judgeConnections(input: {
  readonly samples: readonly {
    readonly at: number;
    readonly busy: number;
    readonly total: number;
  }[];
}): Judgement;
export function databaseWaitShare(input: {
  readonly seconds: number;
  readonly busyAverage: number | null;
  readonly waitingAverage: number | null;
  /** pool 대기 가운데 DB가 연결 대부분의 query를 실행하고 있던 때의 몫. 없으면 DB 탓으로 세는 대기가 없다. */
  readonly databaseWaitingAverage?: number | null;
  readonly idleBusyAverage: number | null;
  readonly apiRequestSeconds: number | null;
  readonly hashSeconds: number | null;
  readonly codeRequests: number | null;
  readonly otherHashQueued: number | null;
  readonly dispatcherSeconds: number | null;
  readonly crowdedRequestSeconds: number | null;
  /** 실시간 일이 DB 연결을 쥔 시간. 회원이 없는 단계는 주지 않는다. */
  readonly realtimeSeconds?: number | null;
}): { readonly low: number; readonly high: number; readonly share: DatabaseShare };
export function judgeWriteLatency(input: {
  readonly operations: readonly {
    readonly operation: string;
    readonly count: number;
    readonly p95Ms: number | null;
    readonly routeAverageMs: number | null;
    readonly apiAverageMs: number | null;
    readonly hashAverageMs: number | null;
  }[];
  readonly share: DatabaseShare;
}): Judgement;
export function judgeConflicts(
  input: Readonly<
    Record<'retries' | 'exhausted' | 'deadlocks' | 'renewalConflicts' | 'writes', number | null>
  >,
): Judgement;
export function judgeInstance(input: {
  readonly minutes: readonly MinuteValue[];
  readonly share: DatabaseShare;
  readonly compared: readonly MinuteValue[] | null;
}): Judgement & { readonly needsComparison: boolean };
export function invalidReasons(input: {
  readonly completed: boolean;
  readonly imagesMatch: boolean | null;
  readonly loadCpuMaxPercent: number | null;
  readonly droppedIterations: number | null;
  readonly limitedJourneyRequests: number | null;
  readonly sampleGaps: number | null;
  readonly missingAwsPeriods: number | null;
  readonly burstEmptied: boolean | null;
  readonly unpreparedRatio: number | null;
  readonly rejectedLoginRatio: number | null;
  readonly entrySignalsLeftOut: number | null;
  readonly rehearsal: boolean;
}): string[];
export function decideRepeats(verdicts: readonly Verdict[]): {
  readonly verdict: Verdict;
  readonly needsAnother: boolean;
};
