import { describe, expect, it, vi } from 'vitest';
import { NotificationOutboxRepository } from './notification-outbox.repository.js';

type TypedSqlLike = {
  sql: string;
  values: readonly unknown[];
};

type NotificationOutboxUpdateCall = [
  {
    where: { id: string };
    data: {
      status?: string;
      lockedAt?: Date | null;
      lockedBy?: string | null;
      lastError?: string;
    };
  },
];

describe('NotificationOutboxRepository', () => {
  it('publishable event claim은 SKIP LOCKED와 status/availableAt guard를 사용한다', async () => {
    const repository = new NotificationOutboxRepository();
    const queryRawTyped = vi.fn<(arg0: TypedSqlLike) => Promise<unknown[]>>().mockResolvedValue([]);
    const now = new Date('2026-06-02T00:00:00.000Z');

    await repository.claimPublishableBatch({ $queryRawTyped: queryRawTyped } as never, {
      limit: 200,
      now,
      claimLeaseMs: 30_000,
      lockedBy: 'test-dispatcher',
    });

    const sqlArg = queryRawTyped.mock.calls[0]?.[0];
    const sqlText = sqlArg?.sql ?? '';
    expect(sqlText).toMatch(/UPDATE\s+"NotificationOutboxEvent"/i);
    expect(sqlText).toMatch(/"status"\s+IN\s+\('PENDING',\s*'FAILED'\)/i);
    expect(sqlText).toMatch(/FOR UPDATE SKIP LOCKED/i);
    expect(sqlText).toMatch(/LIMIT\s+\$4/i);
    expect(sqlArg?.values).toHaveLength(4);
  });

  it('deletePublished와 markPublishFailed는 dispatcher가 상태 전이를 소유한다', async () => {
    const repository = new NotificationOutboxRepository();
    const update = vi.fn<(arg0: unknown) => Promise<unknown>>().mockResolvedValue({});
    const deleteMany = vi.fn<(arg0: unknown) => Promise<unknown>>().mockResolvedValue({ count: 1 });

    await repository.deletePublished(
      { notificationOutboxEvent: { update, deleteMany } },
      { eventId: 'event-1' },
    );
    await repository.markPublishFailed(
      { notificationOutboxEvent: { update, deleteMany } },
      {
        eventId: 'event-2',
        nextAvailableAt: new Date('2026-06-02T00:00:01.000Z'),
        error: 'x'.repeat(2_000),
      },
    );

    // A published row goes; it is not kept as published (data-retention.md DR-R22).
    expect(deleteMany.mock.calls).toEqual([[{ where: { id: 'event-1' } }]]);
    const [failedCall] = update.mock.calls as NotificationOutboxUpdateCall[];
    expect(update).toHaveBeenCalledTimes(1);
    expect(failedCall?.[0]).toMatchObject({
      where: { id: 'event-2' },
      data: { status: 'FAILED', lockedAt: null, lockedBy: null },
    });
    expect(failedCall?.[0].data.lastError).toMatch(/^x{1000}$/);
  });
});
