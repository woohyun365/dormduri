import type { Logger } from '@nestjs/common';
import type { PrismaService } from '../platform/database/prisma.service.js';
import type { LifecycleSweepTaskPort } from './lifecycle-sweep-task.port.js';
import type { LifecycleSweepResult, LifecycleSweepTaskResults } from './lifecycle-sweep.types.js';
import { createSweepTaskRunner, type SweepRunOptions } from './sweep-task-runner.js';

interface LifecycleSweepRunnerDeps {
  prisma: Pick<PrismaService, 'getDatabaseNow'>;
  tasks: readonly LifecycleSweepTaskPort[];
  disabledTasks?: ReadonlySet<string>;
  logger: Pick<Logger, 'error'>;
}

/** State transitions run in `order`; each task is isolated and the run has no time limit. */
export function createLifecycleSweepRunner(deps: LifecycleSweepRunnerDeps) {
  const runner = createSweepTaskRunner<LifecycleSweepTaskResults>({
    sweep: 'lifecycle_sweep',
    tasks: [...deps.tasks].sort((left, right) => left.order - right.order),
    disabledTasks: deps.disabledTasks ?? new Set(),
    logger: deps.logger,
  });

  async function runSweep(now?: Date, options?: SweepRunOptions): Promise<LifecycleSweepResult> {
    return runner.run(now ?? (await deps.prisma.getDatabaseNow()), options);
  }

  return {
    runSweep,
    runPeriodicSweep: runSweep,
    runBoundarySweep: runSweep,
  };
}
