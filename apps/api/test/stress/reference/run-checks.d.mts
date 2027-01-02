import type { Stage } from './stages.js';

export const MAX_STACK_HOURS: number;
export function targetProblems(input: {
  readonly runId: string | undefined;
  readonly sinkRunId: string | undefined;
  readonly referenceAddress: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly k6UserId: number | null;
  readonly ruleset: unknown;
}): string[];
export function startProblems(input: {
  readonly stage: Stage;
  readonly now: number;
  readonly createdAt: number;
  /** 참조 host를 먼저 만들었으면 그때. */
  readonly hostCreatedAt?: number;
  readonly burstPercent: number | null;
}): string[];
export function accountProblems(input: {
  readonly stage: Stage;
  readonly accountSerial: number | null;
  readonly attempt: number;
}): string[];
export function alignedStart(now: number, stage: Stage): number;
export function quietMailCounts(
  samples: readonly {
    readonly api?: Readonly<Record<string, number | null>>;
    readonly apis?: readonly { readonly values: Readonly<Record<string, number | null>> }[];
  }[],
): { readonly api: number; readonly unknown: number } | null;
export function mailProblem(input: {
  readonly sink: { readonly before: number; readonly after: number };
  /** unknown은 그 사이에 늘어난, 결과를 모르는 메일의 수. */
  readonly api: { readonly before: number; readonly after: number; readonly unknown?: number };
}): string | null;
export interface MailCounts {
  readonly sink: number;
  readonly api: number;
  readonly unknown: number;
}
export function mailLedger(first: MailCounts): {
  compare(now: MailCounts): string | null;
  countFromZero(): void;
};
export function memoryProblems(availableKiB: number): string[];
export function notificationArguments(input: {
  readonly stage: Stage;
  readonly accountSerial: number | null;
}): (number | string | null)[];
export function clockOffset(
  answers: readonly {
    readonly sentAt: number;
    readonly answeredAt: number;
    readonly remote: number;
  }[],
): number | null;
export function problemText(error: Error, secrets?: readonly string[]): string;
export function redact(text: string, secrets?: readonly string[]): string;
export function nextSerial(
  earlier: readonly {
    readonly name: string;
    readonly completed?: boolean | undefined;
    readonly refused?: boolean | undefined;
  }[],
  stage: string,
): {
  readonly serial: number;
  readonly accountSerial: number | null;
  readonly attempt: number;
};
export function k6Command(input: {
  readonly stage: Stage;
  readonly run: Readonly<Record<string, string>>;
  readonly serial: number;
  readonly accountSerial: number | null;
  readonly attempt: number;
  readonly token: string;
  readonly localAddresses: string;
  readonly scripts: string;
  readonly output: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
}): { readonly args: string[]; readonly environment: Record<string, string | undefined> };
