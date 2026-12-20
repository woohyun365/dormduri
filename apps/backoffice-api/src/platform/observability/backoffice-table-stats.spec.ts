import { describe, expect, it, vi } from 'vitest';
import type { BackofficeRuntimePrisma } from '../database/backoffice-prisma.js';
import type { BackofficeLogger } from './backoffice-logger.js';
import { BackofficeMetrics } from './backoffice-metrics.js';
import { BACKOFFICE_MAINTENANCE_TABLES, BackofficeTableStats } from './backoffice-table-stats.js';

// The typed query object hides its parameters, so the factory hands them back as they were passed.
vi.mock('@repo/database/sql', () => ({
  getDatabaseTableMaintenanceStats: (tables: string[]) => ({ tables }),
}));

function sample(metrics: string, name: string, table: string): number | undefined {
  const line = metrics
    .split('\n')
    .find((row) => row.startsWith(`${name}{`) && row.includes(`table="${table}"`));
  return line === undefined ? undefined : Number(line.slice(line.lastIndexOf(' ') + 1));
}

function fakePrisma(result: unknown[] | Error) {
  const queryRawTyped = vi.fn(() =>
    result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
  );
  return {
    prisma: { $queryRawTyped: queryRawTyped } as unknown as BackofficeRuntimePrisma,
    queryRawTyped,
  };
}

describe('backoffice table stats', () => {
  it('reads the admin tables the cleanup job rewrites and sets the table gauges', async () => {
    const metrics = new BackofficeMetrics('test');
    const { prisma, queryRawTyped } = fakePrisma([
      {
        tableName: 'AdminSession',
        liveTuples: 200,
        deadTuples: 50,
        lastAutovacuumEpochSeconds: 1_766_000_000,
      },
      // A table PostgreSQL has never analysed reports no counts and no autovacuum time.
      {
        tableName: 'AdminInvitation',
        liveTuples: null,
        deadTuples: null,
        lastAutovacuumEpochSeconds: null,
      },
      { tableName: null, liveTuples: 1, deadTuples: 1, lastAutovacuumEpochSeconds: 1 },
    ]);
    await new BackofficeTableStats(prisma, metrics, {
      event: vi.fn(),
    } as unknown as BackofficeLogger).collectOnce();

    expect(queryRawTyped).toHaveBeenCalledWith({ tables: [...BACKOFFICE_MAINTENANCE_TABLES] });
    const text = await metrics.render();
    expect(sample(text, 'backoffice_db_table_dead_tuple_ratio', 'AdminSession')).toBe(0.25);
    expect(sample(text, 'backoffice_db_table_dead_tuples', 'AdminSession')).toBe(50);
    expect(
      sample(text, 'backoffice_db_table_last_autovacuum_timestamp_seconds', 'AdminSession'),
    ).toBe(1_766_000_000);
    expect(sample(text, 'backoffice_db_table_dead_tuple_ratio', 'AdminInvitation')).toBe(0);
    expect(
      sample(text, 'backoffice_db_table_last_autovacuum_timestamp_seconds', 'AdminInvitation'),
    ).toBeUndefined();
    expect(text).not.toContain('table="null"');
  });

  it('logs the error type only and rethrows when the read fails', async () => {
    const event = vi.fn();
    const { prisma } = fakePrisma(new TypeError('connect to postgresql://user:secret@db failed'));
    await expect(
      new BackofficeTableStats(prisma, new BackofficeMetrics('test'), {
        event,
      } as unknown as BackofficeLogger).collectOnce(),
    ).rejects.toThrow(TypeError);
    expect(event).toHaveBeenCalledWith('error', 'backoffice_table_stats_failed', {
      error: 'TypeError',
    });
    expect(JSON.stringify(event.mock.calls)).not.toContain('secret');
  });
});
