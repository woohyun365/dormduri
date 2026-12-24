import type { RetentionDisposalStep } from '../disposal/retention-disposal-task.js';

/** Request steps of the retention sweep. */
export type RetentionRequestTaskName = 'safety-retention-request' | 'safety-hold-release-request';

export interface RetentionRequestTaskRun {
  handledCount: number;
}

/**
 * Work that a module leaves as rows for the retention_worker role, because its own database role may not write retained
 * data. The module implements the task; the retention sweep opens the transactions and runs it before the disposal
 * tasks. One request is one transaction, so a request that fails stays as it was and the others go on.
 */
export interface RetentionRequestTask {
  readonly name: RetentionRequestTaskName;
  /** Ids of the waiting requests, oldest first, at most `limit`. */
  listWaiting(step: RetentionDisposalStep & { readonly limit: number }): Promise<string[]>;
  /** Does one request and deletes its row. A request that is already gone is done. */
  handle(step: RetentionDisposalStep & { readonly id: string }): Promise<void>;
}
