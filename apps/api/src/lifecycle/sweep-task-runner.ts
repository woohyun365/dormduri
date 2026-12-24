import type { Logger } from '@nestjs/common';

/**
 * One task of a scheduled sweep. `runDeadlineMs` is the clock time the whole run should end by; a task that
 * repeats batches stops at it, and a task that does one step ignores it.
 */
export interface SweepTask<TName extends string = string, TResult = unknown> {
  readonly name: TName;
  run(now: Date, runDeadlineMs: number): Promise<TResult>;
  /** Runs instead of `run` while the task is turned off, so a disposal task keeps reporting overdue rows. */
  observeDisabled?(now: Date): Promise<void>;
}

/**
 * `results` holds the tasks that finished. A failed task is in `failedTasks` and the run counts as failed; a
 * turned-off task is in `disabledTasks`; a task the run time limit or a lost job lock left for the next run is in
 * `deferredTasks`.
 */
export interface SweepRunResult<TResults extends object> {
  ranAt: string;
  results: Partial<TResults>;
  failedTasks: Array<keyof TResults & string>;
  disabledTasks: Array<keyof TResults & string>;
  deferredTasks: Array<keyof TResults & string>;
}

export interface SweepRunOptions {
  /** Asked before each task; false leaves that task and the rest for the next run. A manual run does not pass it. */
  shouldContinue?: () => boolean;
}

interface SweepTaskRunnerOptions<TResults extends object> {
  /** Names the sweep in log lines. */
  sweep: string;
  /** In run order. */
  tasks: readonly SweepTask<keyof TResults & string>[];
  disabledTasks: ReadonlySet<string>;
  /** Unset: the run has no time limit. */
  runTimeLimitMs?: number;
  logger: Pick<Logger, 'error'>;
  clock?: () => number;
}

/**
 * Runs the tasks one by one and catches each task's error, so one failure or backlog does not stop the others.
 * When the run stops early, the next run starts at the first task that did not run; the position lives in this
 * process only and a restart begins from the first task.
 */
export function createSweepTaskRunner<TResults extends object>(
  options: SweepTaskRunnerOptions<TResults>,
) {
  type TaskName = keyof TResults & string;
  const clock = options.clock ?? Date.now;
  let resumeAt: TaskName | null = null;

  async function run(
    now: Date,
    { shouldContinue }: SweepRunOptions = {},
  ): Promise<SweepRunResult<TResults>> {
    const runDeadlineMs =
      options.runTimeLimitMs === undefined
        ? Number.POSITIVE_INFINITY
        : clock() + options.runTimeLimitMs;
    const ordered = rotateToResumePoint(options.tasks, resumeAt);
    resumeAt = null;
    const result: SweepRunResult<TResults> = {
      ranAt: now.toISOString(),
      results: {},
      failedTasks: [],
      disabledTasks: [],
      deferredTasks: [],
    };

    for (const [index, task] of ordered.entries()) {
      if (clock() >= runDeadlineMs || shouldContinue?.() === false) {
        result.deferredTasks = ordered.slice(index).map((deferred) => deferred.name);
        resumeAt = task.name;
        break;
      }
      try {
        if (options.disabledTasks.has(task.name)) {
          result.disabledTasks.push(task.name);
          await task.observeDisabled?.(now);
          continue;
        }
        const taskResult = (await task.run(now, runDeadlineMs)) as TResults[TaskName];
        result.results[task.name] = taskResult;
      } catch (error) {
        result.failedTasks.push(task.name);
        options.logger.error(
          `${options.sweep} task ${task.name} failed`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    return result;
  }

  return { run };
}

function rotateToResumePoint<TTask extends { name: string }>(
  tasks: readonly TTask[],
  resumeAt: string | null,
): TTask[] {
  const start = resumeAt === null ? -1 : tasks.findIndex((task) => task.name === resumeAt);
  if (start <= 0) {
    return [...tasks];
  }
  return [...tasks.slice(start), ...tasks.slice(0, start)];
}
