import type { Prisma } from '@repo/database/client';
import type { RetentionDisposalStep } from '../disposal/retention-disposal-task.js';

/** Request steps of the retention sweep. */
export type RetentionRequestTaskName =
  'safety-retention-request' | 'safety-hold-release-request' | 'account-deletion-request';

export interface RetentionRequestTaskRun {
  handledCount: number;
}

export interface RetentionRequestPreparation {
  readonly id: string;
  /** Reads the request in a short retention_worker transaction of its own. */
  readonly read: <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T>;
}

/**
 * Work that a module leaves as rows for the retention_worker role, because its own database role may not write retained
 * data. The module implements the task; the retention sweep opens the transactions and runs it before the disposal
 * tasks. One request is one transaction, so a request that fails stays as it was and the others go on.
 */
export interface RetentionRequestTask<TPrepared = unknown> {
  readonly name: RetentionRequestTaskName;
  /** Ids of the waiting requests, oldest first, at most `limit`. */
  listWaiting(step: RetentionDisposalStep & { readonly limit: number }): Promise<string[]>;
  /**
   * What has to be written with another database role before the request is handled. It runs outside the transaction of
   * `handle` and hands its answer over, so the request stays and the next run does both again when either fails.
   */
  prepare?(preparation: RetentionRequestPreparation): Promise<TPrepared>;
  /** Does one request and deletes its row, unless the row keeps a result. A request that is already gone is done. */
  handle(
    step: RetentionDisposalStep & { readonly id: string; readonly prepared?: TPrepared },
  ): Promise<void>;
}
