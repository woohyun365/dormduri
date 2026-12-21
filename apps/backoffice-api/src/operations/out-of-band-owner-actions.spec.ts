import { describe, expect, it, vi } from 'vitest';
import type { BackofficeRuntimePrisma } from '../platform/database/backoffice-prisma.js';
import type { BackofficeLogger } from '../platform/observability/backoffice-logger.js';
import { BackofficeMetrics } from '../platform/observability/backoffice-metrics.js';
import { OutOfBandOwnerActions } from './out-of-band-owner-actions.js';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const ROWS = 'backoffice_out_of_band_owner_action_rows';
const LAST_SUCCESS = 'backoffice_out_of_band_owner_action_job_last_success_timestamp_seconds';

function sample(metrics: string, name: string): number | undefined {
  const line = metrics.split('\n').find((row) => row.startsWith(`${name}{`));
  return line === undefined ? undefined : Number(line.slice(line.lastIndexOf(' ') + 1));
}

function setup(count: () => Promise<number>) {
  const counted = vi.fn(count);
  const prisma = { databaseNow: () => Promise.resolve(NOW), adminAuditEvent: { count: counted } };
  const metrics = new BackofficeMetrics('test');
  const event = vi.fn();
  const job = new OutOfBandOwnerActions(prisma as unknown as BackofficeRuntimePrisma, metrics, {
    event,
  } as unknown as BackofficeLogger);
  return { job, metrics, counted, event };
}

describe('out-of-band owner action count (OA-R14)', () => {
  it('counts only the system rows of the two commands and stamps the success time', async () => {
    const { job, metrics, counted } = setup(() => Promise.resolve(2));
    await job.collectOnce();
    expect(counted).toHaveBeenCalledWith({
      where: { actorType: 'SYSTEM', action: { in: ['OWNER_REVOKE', 'PASSWORD_RESET_ISSUE'] } },
    });
    const text = await metrics.render();
    expect(sample(text, ROWS)).toBe(2);
    expect(sample(text, LAST_SUCCESS)).toBe(NOW.getTime() / 1_000);
  });

  it('exposes no count before the first reading, then 0 when there is no row', async () => {
    const { job, metrics } = setup(() => Promise.resolve(0));
    expect(sample(await metrics.render(), ROWS)).toBeUndefined();
    await job.collectOnce();
    await job.collectOnce();
    expect(sample(await metrics.render(), ROWS)).toBe(0);
  });

  it('keeps the last count and success time when a read fails, and logs the error type only', async () => {
    let fail = false;
    const { job, metrics, event } = setup(() =>
      fail
        ? Promise.reject(new TypeError('connect to postgresql://user:secret@db failed'))
        : Promise.resolve(1),
    );
    await job.collectOnce();
    fail = true;
    await expect(job.collectOnce()).rejects.toThrow(TypeError);
    const text = await metrics.render();
    expect(sample(text, ROWS)).toBe(1);
    expect(sample(text, LAST_SUCCESS)).toBe(NOW.getTime() / 1_000);
    expect(event).toHaveBeenCalledWith('error', 'backoffice_out_of_band_owner_actions_failed', {
      error: 'TypeError',
    });
  });
});
