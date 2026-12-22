import { describe, expect, it, vi } from 'vitest';
import type { LifecycleSweepTaskPort } from './lifecycle-sweep-task.port.js';
import { createLifecycleSweepRunner } from './lifecycle-sweep-runner.js';

describe('createLifecycleSweepRunner', () => {
  const now = new Date('2026-06-01T00:00:00.000Z');

  it('runs the state transition tasks in order and keeps each result under its task name', async () => {
    const calls: string[] = [];
    const runner = createLifecycleSweepRunner({
      prisma: { getDatabaseNow: vi.fn().mockResolvedValue(now) },
      tasks: lifecycleTasks(calls),
      logger: { error: vi.fn() },
    });

    const result = await runner.runSweep();

    expect(calls).toEqual([
      'matchTransitions',
      'threadTransitions',
      'matchHistory',
      'participantBackfill',
      'socialSafetyBookmarkCleanupSweep',
      'supportTicketAutoClose',
      'legalRevisionNoticeSweep',
    ]);
    expect(result).toMatchObject({
      ranAt: now.toISOString(),
      results: {
        threadTransitions: { scannedCount: 2, updatedCount: 1 },
        socialSafetyBookmarkCleanupSweep: { scannedCount: 2, expiredCount: 1 },
        supportTicketAutoClose: { closedCount: 4 },
        legalRevisionNoticeSweep: { noticedVersions: 1, queuedMails: 3 },
      },
      failedTasks: [],
      disabledTasks: [],
      deferredTasks: [],
    });
  });

  it('logs a failed task and still runs the tasks after it', async () => {
    const calls: string[] = [];
    const logger = { error: vi.fn() };
    const tasks = lifecycleTasks(calls).map((task) =>
      task.name === 'threadTransitions'
        ? { ...task, run: () => Promise.reject(new Error('thread sweep down')) }
        : task,
    );
    const runner = createLifecycleSweepRunner({
      prisma: { getDatabaseNow: vi.fn().mockResolvedValue(now) },
      tasks,
      logger,
    });

    const result = await runner.runSweep(now);

    expect(result.failedTasks).toEqual(['threadTransitions']);
    expect(result.results).not.toHaveProperty('threadTransitions');
    expect(calls).toContain('legalRevisionNoticeSweep');
    expect(logger.error).toHaveBeenCalledWith(
      'lifecycle_sweep task threadTransitions failed',
      expect.stringContaining('thread sweep down'),
    );
  });

  it('skips a turned-off task and reports it as disabled', async () => {
    const calls: string[] = [];
    const runner = createLifecycleSweepRunner({
      prisma: { getDatabaseNow: vi.fn().mockResolvedValue(now) },
      tasks: lifecycleTasks(calls),
      disabledTasks: new Set(['matchHistory']),
      logger: { error: vi.fn() },
    });

    const result = await runner.runBoundarySweep(now);

    expect(calls).not.toContain('matchHistory');
    expect(result.disabledTasks).toEqual(['matchHistory']);
    expect(result.failedTasks).toEqual([]);
  });
});

function lifecycleTasks(calls: string[]): LifecycleSweepTaskPort[] {
  return [
    makeTask('legalRevisionNoticeSweep', 110, calls, { noticedVersions: 1, queuedMails: 3 }),
    makeTask('supportTicketAutoClose', 50, calls, { closedCount: 4 }),
    makeTask('matchTransitions', 10, calls, {
      expiredRequests: 0,
      expiredUnmatchRequests: 0,
      seasonEndedActiveMatches: 0,
    }),
    makeTask('threadTransitions', 20, calls, { scannedCount: 2, updatedCount: 1 }),
    makeTask('matchHistory', 30, calls, { processedSeasons: 0, rebuiltEntries: 0 }),
    makeTask('participantBackfill', 40, calls, []),
    makeTask('socialSafetyBookmarkCleanupSweep', 45, calls, {
      scannedCount: 2,
      expiredCount: 1,
    }),
  ];
}

function makeTask<TName extends LifecycleSweepTaskPort['name']>(
  name: TName,
  order: number,
  calls: string[],
  result: Awaited<ReturnType<LifecycleSweepTaskPort<TName>['run']>>,
): LifecycleSweepTaskPort<TName> {
  return {
    name,
    order,
    run() {
      calls.push(name);
      return Promise.resolve(result);
    },
  };
}
