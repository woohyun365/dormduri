import type { Rollout } from './stages.js';

export function startWithOneApi(
  command: (name: string) => Promise<unknown>,
  undo: (() => Promise<unknown>)[],
): Promise<void>;
export function prepareApi(
  command: (name: string) => Promise<unknown>,
  beforeHandOver: () => Promise<unknown>,
): Promise<void>;
export function performRollout(input: {
  readonly plan: Rollout;
  readonly startedAt: number;
  readonly times: Record<string, string>;
  readonly command: (name: string) => Promise<unknown>;
  readonly beforeHandOver: () => Promise<unknown>;
  readonly now?: () => number;
  readonly pause: (ms: number) => Promise<unknown>;
}): Promise<void>;
