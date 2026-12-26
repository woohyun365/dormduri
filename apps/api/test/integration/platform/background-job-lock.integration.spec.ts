import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackgroundJobLockService } from '#platform/background-jobs/background-job-lock.service.js';
import { LifecycleSweepService } from '../../../src/app/lifecycle/lifecycle-sweep.service.js';
import { RetentionSweepScheduler } from '../../../src/app/lifecycle/retention-sweep.scheduler.js';
import { PrometheusRegistryService } from '#platform/observability/metrics/prometheus-registry.service.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationAdminPrisma,
  createIntegrationDatabaseSandbox,
  type IntegrationDatabaseSandbox,
} from '#api-test/integration/_support/integration-db.js';
import { cleanupIntegrationTestResources } from '#api-test/integration/_support/integration-suite.js';

/** Longer than the auth mail dispatcher interval (1 s) and the lock retry (1 s) together. */
const SCHEDULED_RUNS_WINDOW_MS = 3_000;

/** The jobs with a recorded run. A run that failed counts: these tests are about where a job starts, not how it ends. */
async function jobsThatRan(app: INestApplication) {
  const register = app.get(PrometheusRegistryService).getRegister();
  const jobs = new Set<string>();
  for (const name of [
    'api_background_job_last_success_timestamp_seconds',
    'api_background_job_failures_total',
  ]) {
    const { values } = (await register.getSingleMetric(name)?.get()) ?? { values: [] };
    for (const { value, labels } of values) {
      if (value > 0) jobs.add(String((labels as Record<string, unknown>).job));
    }
  }
  return [...jobs].sort();
}

function runsJobs(app: INestApplication) {
  return app.get(BackgroundJobLockService).canStart();
}

function scrape(app: INestApplication) {
  return request(app.getHttpServer() as Server).get('/internal/metrics');
}

/** Holds the next scheduled lifecycle sweep of `app` open until `finish`. */
async function startPendingSweep(app: INestApplication) {
  await vi.waitFor(() => expect(runsJobs(app)).toBe(true), { timeout: 5_000 });
  const service = app.get(LifecycleSweepService);
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  vi.spyOn(service, 'refreshBoundarySchedules').mockResolvedValue(undefined);
  const run = vi.spyOn(service, 'runPeriodicSweep').mockImplementation(async (now) => {
    await pending;
    return service.runSweep(now);
  });
  const scheduled = service as unknown as {
    runScheduledSweep(mode: 'periodic'): Promise<void>;
  };
  // The sweep that starts with the lock may still run, and a scheduled run is skipped while another one is.
  await vi.waitFor(
    () => {
      void scheduled.runScheduledSweep('periodic');
      expect(run).toHaveBeenCalledOnce();
    },
    { timeout: 5_000 },
  );
  return finish;
}

/** One scheduled retention run of `app`, as its interval starts it. */
function runScheduledRetentionSweep(app: INestApplication) {
  const scheduler = app.get(RetentionSweepScheduler);
  const scheduled = scheduler as unknown as { runScheduledSweep(): Promise<void> };
  return scheduled.runScheduledSweep();
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// During a deploy the old and the new API run together on one database (infra/user-host/README.md).
describe('background job lock integration', () => {
  const sandboxes: IntegrationDatabaseSandbox[] = [];
  const apps: INestApplication[] = [];
  const restoreEnv: Array<() => void> = [];

  afterEach(async () => {
    await cleanupIntegrationTestResources({
      closeApp: async () => {
        for (const app of apps.splice(0).reverse()) await app.close();
      },
      cleanupDatabase: async () => {
        for (const sandbox of sandboxes.splice(0)) await sandbox.cleanup();
      },
    });
    while (restoreEnv.length > 0) restoreEnv.pop()?.();
  });

  function setEnv(key: string, value: string) {
    const previous = process.env[key];
    process.env[key] = value;
    restoreEnv.push(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  async function startSandbox(name: string) {
    const sandbox = await createIntegrationDatabaseSandbox(name);
    sandboxes.push(sandbox);
    return sandbox;
  }

  async function startApi() {
    setEnv('LIFECYCLE_SWEEP_ENABLED', 'true');
    setEnv('AUTH_MAIL_DISPATCHER_ENABLED', 'true');
    const { app } = await createIntegrationApp();
    apps.push(app);
    return app;
  }

  it('runs the scheduled jobs in one of two APIs on the same schema', async () => {
    await startSandbox('background_job_lock_single');
    const first = await startApi();
    const second = await startApi();

    await wait(SCHEDULED_RUNS_WINDOW_MS);

    expect(await jobsThatRan(first)).toEqual([
      'auth_mail_dispatcher',
      'lifecycle_sweep',
      'retention_sweep',
    ]);
    expect(await jobsThatRan(second)).toEqual([]);

    // One scrape target reaches either API; the one without the jobs leaves the answer to the other.
    expect((await scrape(first).expect(200)).text).toMatch(
      /^api_background_job_lock_held\{[^}]*\} 1$/mu,
    );
    await scrape(second).expect(404);
  });

  it('keeps one lock per schema of the same database', async () => {
    await startSandbox('background_job_lock_schema_a');
    const first = await startApi();
    await startSandbox('background_job_lock_schema_b');
    const second = await startApi();

    await vi.waitFor(() => expect(runsJobs(first)).toBe(true), { timeout: 5_000 });
    await vi.waitFor(() => expect(runsJobs(second)).toBe(true), { timeout: 5_000 });
  });

  it('leaves the lock to an API that has jobs to run', async () => {
    await startSandbox('background_job_lock_idle');
    const { app: idle } = await createIntegrationApp();
    apps.push(idle);
    const working = await startApi();

    await vi.waitFor(() => expect(runsJobs(working)).toBe(true), { timeout: 5_000 });
    expect(runsJobs(idle)).toBe(false);
    await scrape(idle).expect(200);
    await scrape(working).expect(200);
  });

  it('hands the jobs over after the run in progress ends, and the other API starts them at once', async () => {
    await startSandbox('background_job_lock_hand_over');
    const first = await startApi();
    const second = await startApi();
    const finishSweep = await startPendingSweep(first);

    const handedOver = first.get(BackgroundJobLockService).handOver();
    await wait(SCHEDULED_RUNS_WINDOW_MS);
    expect(runsJobs(first)).toBe(false);
    expect(runsJobs(second)).toBe(false);
    await scrape(first).expect(200);

    finishSweep();
    await handedOver;
    await scrape(first).expect(404);
    await vi.waitFor(
      async () =>
        expect(await jobsThatRan(second)).toEqual([
          'auth_mail_dispatcher',
          'lifecycle_sweep',
          'retention_sweep',
        ]),
      { timeout: 10_000, interval: 100 },
    );
    await scrape(second).expect(200);

    // The one that handed over stays out while the lock is free.
    await second.close();
    apps.splice(apps.indexOf(second), 1);
    await wait(SCHEDULED_RUNS_WINDOW_MS);
    expect(runsJobs(first)).toBe(false);
  });

  it('leaves the withdrawals operators asked for to the API that runs the jobs', async () => {
    const sandbox = await startSandbox('background_job_lock_withdrawal');
    const admin = createIntegrationAdminPrisma(sandbox);
    try {
      const first = await startApi();
      const second = await startApi();
      await vi.waitFor(async () => expect(await jobsThatRan(first)).toContain('retention_sweep'), {
        timeout: 10_000,
        interval: 100,
      });
      // The account is gone already, so the run that takes the request only deletes it.
      const ask = () =>
        admin.safetyRetentionRequest.create({
          data: {
            kind: 'ACCOUNT_DELETION',
            targetUserId: 'withdrawn-member',
            operatorAuditEventId: randomUUID(),
            requestedAt: new Date(),
          },
        });
      const waiting = () => admin.safetyRetentionRequest.count();

      await ask();
      await runScheduledRetentionSweep(second);
      expect(await waiting()).toBe(1);
      await runScheduledRetentionSweep(first);
      expect(await waiting()).toBe(0);

      await ask();
      await first.get(BackgroundJobLockService).handOver();
      await vi.waitFor(async () => expect(await waiting()).toBe(0), {
        timeout: 10_000,
        interval: 100,
      });
      await ask();
      await runScheduledRetentionSweep(first);
      expect(await waiting()).toBe(1);
    } finally {
      await admin.$disconnect();
    }
  });

  it('passes the jobs on when the API that runs them stops, after its run in progress ended', async () => {
    await startSandbox('background_job_lock_stop');
    const first = await startApi();
    const second = await startApi();
    const finishSweep = await startPendingSweep(first);

    const closed = first.close();
    apps.splice(apps.indexOf(first), 1);
    await wait(SCHEDULED_RUNS_WINDOW_MS);
    expect(runsJobs(second)).toBe(false);

    finishSweep();
    await closed;
    await vi.waitFor(() => expect(runsJobs(second)).toBe(true), { timeout: 5_000 });
  });

  it('takes the lock again after its LISTEN session was ended', async () => {
    const sandbox = await startSandbox('background_job_lock_reconnect');
    const app = await startApi();
    await vi.waitFor(() => expect(runsJobs(app)).toBe(true), { timeout: 5_000 });
    const admin = new Client({ connectionString: sandbox.databaseUrl });
    await admin.connect();
    try {
      const { rows } = await admin.query<{ application_name: string; ended: boolean }>(
        `SELECT a.application_name, pg_terminate_backend(a.pid) AS ended
           FROM pg_locks l JOIN pg_stat_activity a USING (pid)
          WHERE l.locktype = 'advisory' AND l.granted
            AND l.objid = (hashtext($1)::bigint & 4294967295)::oid`,
        [sandbox.schemaName],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ ended: true });
      expect(rows[0]!.application_name).toMatch(/-listen$/u);
    } finally {
      await admin.end();
    }

    await vi.waitFor(() => expect(runsJobs(app)).toBe(false), { timeout: 2_000, interval: 5 });
    // Not knowing who has the lock is no reason to hide the metrics.
    await scrape(app).expect(200);
    await vi.waitFor(() => expect(runsJobs(app)).toBe(true), { timeout: 10_000 });
  });
});
