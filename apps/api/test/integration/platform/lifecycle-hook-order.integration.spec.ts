import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthMailDispatcherService } from '#user/auth/mail/auth-mail-dispatcher.service.js';
import { LifecycleSweepService } from '../../../src/app/lifecycle/lifecycle-sweep.service.js';
import { RetentionSweepScheduler } from '../../../src/app/lifecycle/retention-sweep.scheduler.js';
import { NotificationMailDispatcherService } from '#engagement/notifications/mail/notification-mail-dispatcher.service.js';
import { NotificationOutboxDispatcherService } from '#engagement/notifications/outbox/notification-dispatcher.service.js';
import { DatabaseTableStatsService } from '#platform/database/database-table-stats.service.js';
import { ManagedPrismaClient } from '#platform/database/prisma.service.js';
import { RealtimeConnectionLifetimeService } from '#platform/realtime/lifetime/realtime-connection-lifetime.service.js';
import { RealtimeListenConnectionService } from '#platform/realtime/listen/realtime-listen-connection.service.js';
import { RealtimeClusterAdapterService } from '#platform/realtime/transport/realtime-cluster-adapter.service.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import { createIntegrationDatabaseSandbox } from '#api-test/integration/_support/integration-db.js';
import { cleanupIntegrationTestResources } from '#api-test/integration/_support/integration-suite.js';

// Background workers poll the database through the Prisma clients. They must start after every client has
// connected and stop before any client disconnects. NestJS orders lifecycle hooks by module and component
// hierarchy, so this pins the order the API relies on across framework upgrades.
const WORKERS = [
  AuthMailDispatcherService,
  NotificationOutboxDispatcherService,
  NotificationMailDispatcherService,
  LifecycleSweepService,
  RetentionSweepScheduler,
  DatabaseTableStatsService,
  // The realtime platform LISTEN connection runs on the runtime role outside the Prisma pool.
  RealtimeListenConnectionService,
  // Its judgments of the open connections read the database.
  RealtimeConnectionLifetimeService,
] as const;

const restores: Array<() => void> = [];

function recordHook(prototype: object, method: string, label: string, events: string[]) {
  const original = Reflect.get(prototype, method) as (this: unknown, ...args: unknown[]) => unknown;
  Reflect.set(prototype, method, async function (this: unknown, ...args: unknown[]) {
    const name = label === 'prisma' ? (this as object).constructor.name : label;
    events.push(`${name}:${method}:begin`);
    await original.apply(this, args);
    events.push(`${name}:${method}:end`);
  });
  restores.push(() => Reflect.set(prototype, method, original));
}

function indices(events: string[], suffix: string, names: readonly string[]) {
  return events.flatMap((event, index) =>
    names.some((name) => event === `${name}:${suffix}`) ? [index] : [],
  );
}

describe('API lifecycle hook order', () => {
  afterEach(() => {
    while (restores.length > 0) restores.pop()?.();
    vi.unstubAllEnvs();
  });

  it('starts workers after the Prisma clients connect and stops them before the clients disconnect', async () => {
    const events: string[] = [];
    recordHook(ManagedPrismaClient.prototype, 'onModuleInit', 'prisma', events);
    recordHook(ManagedPrismaClient.prototype, 'onModuleDestroy', 'prisma', events);
    for (const worker of WORKERS) {
      recordHook(worker.prototype, 'onApplicationBootstrap', worker.name, events);
      recordHook(worker.prototype, 'onModuleDestroy', worker.name, events);
    }

    const sandbox = await createIntegrationDatabaseSandbox('lifecycle_hook_order');
    const { app } = await createIntegrationApp().catch(async (error: unknown) => {
      await sandbox.cleanup();
      throw error;
    });
    await cleanupIntegrationTestResources({
      closeApp: () => app.close(),
      cleanupDatabase: () => sandbox.cleanup(),
    });

    const prismaClients = ['PrismaService', 'RetentionWorkerPrismaService'];
    const workers = WORKERS.map((worker) => worker.name);
    expect(indices(events, 'onModuleInit:end', prismaClients)).toHaveLength(prismaClients.length);
    expect(indices(events, 'onModuleDestroy:begin', prismaClients)).toHaveLength(
      prismaClients.length,
    );
    expect(indices(events, 'onApplicationBootstrap:begin', workers)).toHaveLength(workers.length);
    expect(indices(events, 'onModuleDestroy:end', workers)).toHaveLength(workers.length);

    expect(Math.max(...indices(events, 'onModuleInit:end', prismaClients))).toBeLessThan(
      Math.min(...indices(events, 'onApplicationBootstrap:begin', workers)),
    );
    expect(Math.max(...indices(events, 'onModuleDestroy:end', workers))).toBeLessThan(
      Math.min(...indices(events, 'onModuleDestroy:begin', prismaClients)),
    );
  });

  it('closes the Socket.IO cluster adapter and its last queries before the Prisma clients disconnect', async () => {
    const events: string[] = [];
    recordHook(ManagedPrismaClient.prototype, 'onModuleDestroy', 'prisma', events);
    recordHook(
      RealtimeClusterAdapterService.prototype,
      'onModuleDestroy',
      RealtimeClusterAdapterService.name,
      events,
    );

    const sandbox = await createIntegrationDatabaseSandbox('lifecycle_cluster_adapter');
    const { app } = await createIntegrationApp().catch(async (error: unknown) => {
      await sandbox.cleanup();
      throw error;
    });
    await cleanupIntegrationTestResources({
      closeApp: () => app.close(),
      cleanupDatabase: () => sandbox.cleanup(),
    });

    const adapterEnd = events.indexOf(`${RealtimeClusterAdapterService.name}:onModuleDestroy:end`);
    expect(adapterEnd).toBeGreaterThanOrEqual(0);
    expect(adapterEnd).toBeLessThan(
      Math.min(
        ...indices(events, 'onModuleDestroy:begin', [
          'PrismaService',
          'RetentionWorkerPrismaService',
        ]),
      ),
    );
  });

  it('waits for an in-progress scheduled sweep before any Prisma client disconnects', async () => {
    const events: string[] = [];
    recordHook(ManagedPrismaClient.prototype, 'onModuleDestroy', 'prisma', events);
    // Only an API whose jobs are on takes the background job lock, and a scheduled sweep runs only with it.
    vi.stubEnv('LIFECYCLE_SWEEP_ENABLED', 'true');

    const sandbox = await createIntegrationDatabaseSandbox('lifecycle_shutdown_drain');
    const { app } = await createIntegrationApp().catch(async (error: unknown) => {
      await sandbox.cleanup();
      throw error;
    });
    const sweepService = app.get(LifecycleSweepService, { strict: false });
    let finishSweep!: () => void;
    const pendingSweep = new Promise<void>((resolve) => {
      finishSweep = resolve;
    });
    vi.spyOn(sweepService, 'refreshBoundarySchedules').mockResolvedValue(undefined);
    const run = vi.spyOn(sweepService, 'runPeriodicSweep').mockImplementation(async () => {
      await pendingSweep;
      events.push('sweep:end');
      return {} as Awaited<ReturnType<LifecycleSweepService['runPeriodicSweep']>>;
    });
    await vi.waitFor(
      () => {
        void (
          sweepService as unknown as { runScheduledSweep(mode: 'periodic'): Promise<void> }
        ).runScheduledSweep('periodic');
        expect(run).toHaveBeenCalledOnce();
      },
      { timeout: 5_000 },
    );

    const closed = cleanupIntegrationTestResources({
      closeApp: () => app.close(),
      cleanupDatabase: () => sandbox.cleanup(),
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(events.filter((event) => event.endsWith('onModuleDestroy:begin'))).toEqual([]);

    finishSweep();
    await closed;

    const sweepEnd = events.indexOf('sweep:end');
    expect(sweepEnd).toBeGreaterThanOrEqual(0);
    expect(sweepEnd).toBeLessThan(
      events.findIndex((event) => event.endsWith('onModuleDestroy:begin')),
    );
  });
});
