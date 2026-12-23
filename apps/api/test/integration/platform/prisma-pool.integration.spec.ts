import type { ConfigType } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import databaseConfig from '../../../src/platform/database/database.config.js';
import { PrometheusRegistryService } from '../../../src/platform/observability/metrics/prometheus-registry.service.js';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';

describe('Prisma pool under load', () => {
  const suite = useIntegrationTestSuite('prisma_pool');

  /** Starts as many transactions as the pool has connections and resolves once every connection is taken. */
  async function takeEveryConnection() {
    const { poolMax } = suite.app.get<ConfigType<typeof databaseConfig>>(databaseConfig.KEY, {
      strict: false,
    });
    const released = signal();
    const taken = signal();
    let holding = 0;
    const holders = Array.from({ length: poolMax }, () =>
      suite.prisma.$transaction(async () => {
        holding += 1;
        if (holding === poolMax) taken.resolve();
        await released.promise;
      }),
    );
    await taken.promise;
    return {
      release: () => {
        released.resolve();
        return Promise.all(holders);
      },
    };
  }

  async function scrapedPool() {
    const scrape = await suite.app.get(PrometheusRegistryService, { strict: false }).metrics();
    const value = (state: string) => {
      const line = scrape
        .split('\n')
        .find(
          (text) =>
            text.startsWith('api_prisma_pool_connections{') && text.includes(`state="${state}"`),
        );
      return Number(line?.split(' ').at(-1));
    };
    return { idle: value('idle'), waiting: value('waiting') };
  }

  it('metric을 읽을 때마다 그 시점의 쉬는 연결과 대기 수를 준다', async () => {
    const pool = await takeEveryConnection();
    const waiting = Array.from({ length: 3 }, () =>
      suite.prisma.$transaction(() => Promise.resolve()),
    );

    await expect.poll(() => suite.prisma.snapshotPoolMetrics().waiting).toBe(3);
    await expect(scrapedPool()).resolves.toEqual({ idle: 0, waiting: 3 });

    await pool.release();
    await Promise.all(waiting);
    const after = await scrapedPool();
    expect(after.waiting).toBe(0);
    expect(after.idle).toBeGreaterThan(0);
  });

  it('빈 연결을 2초 넘게 기다린 transaction도 실패하지 않고 끝난다', async () => {
    const pool = await takeEveryConnection();
    const late = suite.prisma.$transaction(() => Promise.resolve('done'));
    const outcome = late.catch((error: unknown) => error);

    await new Promise((resolve) => setTimeout(resolve, 2_500));
    await pool.release();

    expect(await outcome).toBe('done');
  });
});

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
