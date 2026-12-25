import type { Stage } from './stages.js';

export interface StageAnswer {
  readonly exit: number | null;
  readonly lines: readonly string[];
}
export interface JournalEntry {
  readonly turn?: string;
  readonly stage?: string;
  readonly result: string;
  readonly cause?: string | undefined;
  readonly detail?: readonly string[];
}
interface Report {
  readonly stages: readonly { readonly needsComparison?: boolean }[];
  readonly criteria: Readonly<Record<string, { readonly needsAnother: boolean }>>;
}

export function decide(
  answer: StageAnswer,
): 'done' | 'incomplete' | 'mail' | 'memory' | 'renew' | 'short' | 'stop';
export function settingsProblems(
  production: string | undefined,
  reference: string | undefined,
): string[];
export function repeats(report: Pick<Report, 'criteria'>): string[];
export function runSeries(input: {
  readonly order: readonly string[];
  readonly stages: Readonly<Record<string, Stage>>;
  readonly earlier: readonly JournalEntry[];
  readonly acceptBurst: boolean;
  readonly skipShort: boolean;
  readonly acceptSettings: boolean;
  readonly productionSettings: string;
  readonly settings: () => Promise<string>;
  readonly startBurst: () => Promise<number>;
  readonly wait: (ms: number) => Promise<unknown>;
  readonly record: (entry: JournalEntry) => unknown;
  readonly metrics: () => Promise<boolean>;
  readonly report: () => Promise<Report>;
  readonly runStage: (stage: string) => Promise<StageAnswer>;
  readonly resetApi: () => Promise<unknown>;
  readonly resetMailDelay: () => Promise<unknown>;
  readonly resetRollout: () => Promise<unknown>;
  readonly resetNotifications: () => Promise<unknown>;
}): Promise<'finished' | 'refused' | 'stopped'>;
