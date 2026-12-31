import type { INestApplication } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { PrismaClient } from '@repo/database/client';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../../src/app/app.module.js';
import authOperationsConfig from '#user/auth/operations/config/auth-operations.config.js';
import { AuthRetentionDisposalTasks } from '#user/auth/operations/cleanup/auth-retention-disposal.tasks.js';
import { RetentionSweepScheduler } from '../../../../src/app/lifecycle/retention-sweep.scheduler.js';
import { PrismaService, RetentionWorkerPrismaService } from '#platform/database/prisma.service.js';
import { createHttpAdapter } from '#platform/http/http-adapter.js';
import { PrometheusRegistryService } from '#platform/observability/metrics/prometheus-registry.service.js';
import {
  AUTH_LOGIN_ATTEMPT_RETENTION_DAYS,
  AUTH_SECURITY_EVENT_RETENTION_DAYS,
  AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS,
  RETENTION_DAY_MS,
} from '#compliance/retention/catalogue/retention-periods.js';
import type { RetentionDisposalTask } from '#compliance/retention/disposal/retention-disposal-task.js';
import { capturePrismaQueryTrace } from '#api-test/integration/_support/integration-query-trace.js';
import {
  createIntegrationAdminPrisma,
  createIntegrationDatabaseSandbox,
  type IntegrationDatabaseSandbox,
} from '#api-test/integration/_support/integration-db.js';
import { cleanupIntegrationTestResources } from '#api-test/integration/_support/integration-suite.js';

const FAILING_TASK = 'auth-login-attempt';
const RETENTION_SWEEP_TASKS = [
  'thread-retention-activation',
  'archive-job-retry',
  'safety-retention-request',
  'safety-hold-release-request',
  'account-deletion-request',
  'retained-vault-object',
  'retained-identity-anchor',
  'detached-archive-job',
  'retention-case',
  'retention-access-log',
  'registration-block',
  'account-carryover',
  'member-feedback',
  'member-feedback-note',
  'data-disposal-record',
  'auth-expired-session',
  'auth-verification-code',
  'auth-verification-request-log',
  'auth-login-attempt',
  'auth-security-event',
  'auth-verification-mail',
  'auth-realtime-ticket',
  'support-ticket',
  'support-incident-ticket',
  'report-case',
  'sanction',
  'content-measure',
  'user-block',
  'user-notification',
  'product-metrics',
  'signup-attributions',
  'user-account',
] as const;

type MetricSample = { labels: Record<string, string | number>; value: number };

async function readSamples(registry: PrometheusRegistryService, name: string) {
  const metric = registry.getRegister().getSingleMetric(name);
  if (!metric) return [];
  const { values } = await metric.get();
  return values as MetricSample[];
}

function daysAgo(days: number) {
  return new Date(Date.now() - days * RETENTION_DAY_MS);
}

// One disposal task failing must not stop the others, and the alert names that task alone.
describe('retention sweep task isolation integration', () => {
  let sandbox: IntegrationDatabaseSandbox | null = null;
  let adminPrisma: PrismaClient | null = null;
  let app: INestApplication | null = null;
  const restoreEnv: Array<() => void> = [];

  afterEach(async () => {
    await cleanupIntegrationTestResources({
      closeApp: async () => {
        await app?.close();
        await adminPrisma?.$disconnect();
      },
      cleanupDatabase: () => sandbox?.cleanup() ?? Promise.resolve(),
    });
    while (restoreEnv.length > 0) restoreEnv.pop()?.();
    app = null;
    adminPrisma = null;
    sandbox = null;
  });

  function setEnv(key: string, value: string) {
    const previous = process.env[key];
    process.env[key] = value;
    restoreEnv.push(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  it('runs every other task and counts a failure only for the task whose batch threw', async () => {
    sandbox = await createIntegrationDatabaseSandbox('retention_sweep_isolation');
    adminPrisma = createIntegrationAdminPrisma(sandbox);

    // Due rows for a task before the failing one, for the failing one and for one after it.
    await adminPrisma.verificationCodeRequestLog.create({
      data: {
        subjectKey: 'isolation-subject',
        purpose: 'SIGNUP',
        requestIpKey: 'isolation-ip',
        createdAt: daysAgo(AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS + 2),
      },
    });
    await adminPrisma.loginAttempt.create({
      data: {
        emailNormalized: 'isolation@kangwon.ac.kr',
        failureCount: 1,
        lastFailedAt: daysAgo(AUTH_LOGIN_ATTEMPT_RETENTION_DAYS + 2),
      },
    });
    await adminPrisma.authSecurityEvent.create({
      data: {
        type: 'LOGIN_FAILURE',
        createdAt: daysAgo(AUTH_SECURITY_EVENT_RETENTION_DAYS + 2),
      },
    });

    // The scheduled run is the one that records metrics; it starts on bootstrap when the sweep is on.
    setEnv('LIFECYCLE_SWEEP_ENABLED', 'true');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthRetentionDisposalTasks)
      .useFactory({
        factory: (settings: ConfigType<typeof authOperationsConfig>) => {
          const real = new AuthRetentionDisposalTasks(settings);
          return {
            all: real.all.map((task): RetentionDisposalTask =>
              task.name === FAILING_TASK
                ? {
                    name: task.name,
                    disposeBatch: () => Promise.reject(new Error('injected batch failure')),
                    findOldestDueAt: (step) => task.findOldestDueAt(step),
                  }
                : task,
            ),
          };
        },
        inject: [authOperationsConfig.KEY],
      })
      .compile();
    app = moduleRef.createNestApplication(createHttpAdapter(false));
    await app.init();
    const registry = app.get(PrometheusRegistryService);

    // Closing waits for the scheduled run that bootstrap started (scheduled-sweep-gate drain).
    await app.close();
    app = null;

    const taskFailures = (
      await readSamples(registry, 'api_background_job_task_failures_total')
    ).filter((sample) => sample.value > 0);
    expect(taskFailures.map(({ labels }) => `${labels.job}/${labels.task}`)).toEqual([
      `retention_sweep/${FAILING_TASK}`,
    ]);
    expect(taskFailures[0]?.value).toBe(1);

    const retentionSucceeded = (
      await readSamples(registry, 'api_background_job_task_last_success_timestamp_seconds')
    )
      .filter(({ labels, value }) => labels.job === 'retention_sweep' && value > 0)
      .map(({ labels }) => String(labels.task))
      .sort();
    expect(retentionSucceeded).toEqual(
      RETENTION_SWEEP_TASKS.filter((task) => task !== FAILING_TASK).sort(),
    );

    const runFailures = (await readSamples(registry, 'api_background_job_failures_total')).filter(
      ({ labels }) => labels.job === 'retention_sweep',
    );
    expect(runFailures.map(({ value }) => value)).toEqual([1]);

    // The tasks before and after the failing one deleted their due rows; the failing task's row stays.
    expect(await adminPrisma.verificationCodeRequestLog.count()).toBe(0);
    expect(await adminPrisma.authSecurityEvent.count()).toBe(0);
    expect(await adminPrisma.loginAttempt.count()).toBe(1);
  });

  // Records what one retention sweep run costs when nothing is due.
  it('keeps an empty retention sweep run to a bounded number of queries', async () => {
    sandbox = await createIntegrationDatabaseSandbox('retention_sweep_empty_run');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication(createHttpAdapter(false));
    await app.init();
    const prisma = app.get(PrismaService);
    const retentionPrisma = app.get(RetentionWorkerPrismaService);
    const scheduler = app.get(RetentionSweepScheduler);

    const startedAt = performance.now();
    const traced = await capturePrismaQueryTrace(prisma, () =>
      capturePrismaQueryTrace(retentionPrisma, () => scheduler.runSweep()),
    );
    const durationMs = Math.round(performance.now() - startedAt);
    const runtimeQueries = traced.events.length;
    const workerQueries = traced.result.events.length;
    const result = traced.result.result;

    expect(result.failedTasks).toEqual([]);
    expect(result.deferredTasks).toEqual([]);
    expect(Object.keys(result.results).sort()).toEqual([...RETENTION_SWEEP_TASKS].sort());
    console.info(
      `[retention-sweep-empty-run] runtimeQueries=${runtimeQueries} workerQueries=${workerQueries} durationMs=${durationMs}`,
    );
    // The bound grows with the task list, so a task that asks far more than the others still shows.
    expect(runtimeQueries + workerQueries).toBeLessThanOrEqual(RETENTION_SWEEP_TASKS.length * 7);
  });
});
