import { describe, expect, it, vi } from 'vitest';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '../platform/database/backoffice-prisma.js';
import { BackofficeMetrics } from '../platform/observability/backoffice-metrics.js';
import type { AdminAuditWriter } from './admin-audit-writer.js';
import {
  BULK_TARGET_VIEW_LIMIT,
  BULK_TARGET_VIEW_WINDOW_MS,
  TargetViewAudit,
  type TargetView,
} from './target-view-audit.js';

const NOW_SECONDS = 1_800_000_000;
const VIEW: TargetView = {
  actor: { accountId: 'account-1', sessionId: 'session-1', requestId: 'request-1' },
  targetType: 'SUPPORT_TICKET',
  targetId: 'ticket-1',
  purpose: 'SUPPORT_HANDLING',
};

function setup(views: number, write: () => Promise<string> = () => Promise.resolve('audit-1')) {
  const record = vi.fn(write);
  const count = vi.fn(() => Promise.resolve(views));
  const tx = {
    $queryRawTyped: vi.fn(() => Promise.resolve([{ epochSeconds: NOW_SECONDS }])),
    adminAuditEvent: { count },
  } as unknown as BackofficeTransaction;
  let committed = false;
  const prisma = {
    $transaction: vi.fn(async (work: (client: BackofficeTransaction) => Promise<unknown>) => {
      const result = await work(tx);
      committed = true;
      return result;
    }),
  } as unknown as Pick<BackofficeRuntimePrisma, '$transaction'>;
  const metrics = new BackofficeMetrics('test');
  const raised: boolean[] = [];
  const securityEvent = metrics.securityEvent.bind(metrics);
  vi.spyOn(metrics, 'securityEvent').mockImplementation((event) => {
    raised.push(committed);
    securityEvent(event);
  });
  const audit = new TargetViewAudit({ record } as unknown as AdminAuditWriter, metrics);
  const bulkViews = async () =>
    Number(
      /backoffice_security_events_total\{event="bulk_target_view"[^}]*\} (\d+)/u.exec(
        await metrics.render(),
      )?.[1],
    );
  return { tx, prisma, record, count, audit, bulkViews, raised };
}

describe('target-view audit (OA-R12)', () => {
  it('writes one TARGET_VIEW row naming the target and the fixed purpose, in the given transaction', async () => {
    const { tx, record, audit } = setup(1);
    await audit.record(tx, VIEW);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(tx, {
      actorType: 'ADMIN',
      actorAccountId: 'account-1',
      sessionId: 'session-1',
      accessPath: 'SSM_PORT_FORWARD',
      requestId: 'request-1',
      action: 'TARGET_VIEW',
      targetType: 'SUPPORT_TICKET',
      targetId: 'ticket-1',
      result: 'SUCCEEDED',
      metadata: { purpose: 'SUPPORT_HANDLING' },
    });
  });

  it("counts the operator's views of the last hour on the database clock", async () => {
    const { tx, count, audit } = setup(1);
    await audit.record(tx, VIEW);
    expect(count).toHaveBeenCalledWith({
      where: {
        actorAccountId: 'account-1',
        action: 'TARGET_VIEW',
        occurredAt: { gt: new Date(NOW_SECONDS * 1_000 - BULK_TARGET_VIEW_WINDOW_MS) },
      },
    });
  });

  it('raises the bulk view event only for views past the limit', async () => {
    const atLimit = setup(BULK_TARGET_VIEW_LIMIT);
    await atLimit.audit.open(atLimit.prisma, (_tx, recordView) => recordView(VIEW));
    expect(await atLimit.bulkViews()).toBe(0);

    const past = setup(BULK_TARGET_VIEW_LIMIT + 1);
    await past.audit.open(past.prisma, (_tx, recordView) => recordView(VIEW));
    await past.audit.open(past.prisma, (_tx, recordView) => recordView(VIEW));
    expect(await past.bulkViews()).toBe(2);
  });

  it('raises the event after the read has committed and hands back what the read returned', async () => {
    const past = setup(BULK_TARGET_VIEW_LIMIT + 1);
    const read = await past.audit.open(past.prisma, async (tx, recordView) => {
      expect(tx).toBe(past.tx);
      await recordView(VIEW);
      expect(past.raised).toEqual([]);
      return 'thread';
    });
    expect(read).toBe('thread');
    expect(past.raised).toEqual([true]);
  });

  it('raises nothing for a read that rolls back after its view was recorded', async () => {
    const past = setup(BULK_TARGET_VIEW_LIMIT + 1);
    await expect(
      past.audit.open(past.prisma, async (_tx, recordView) => {
        await recordView(VIEW);
        throw new Error('the read failed after the audit');
      }),
    ).rejects.toThrow('the read failed after the audit');
    expect(past.record).toHaveBeenCalledTimes(1);
    expect(await past.bulkViews()).toBe(0);
  });

  it('writes a member search without a match as a view with no target and counts it', async () => {
    const past = setup(BULK_TARGET_VIEW_LIMIT + 1);
    await past.audit.open(past.prisma, (_tx, _recordView, recordEmptyLookup) =>
      recordEmptyLookup({ actor: VIEW.actor, purpose: 'NICKNAME_REVIEW' }),
    );
    expect(past.record).toHaveBeenCalledExactlyOnceWith(
      past.tx,
      expect.objectContaining({
        actorAccountId: 'account-1',
        action: 'TARGET_VIEW',
        targetType: 'USER_ACCOUNT',
        targetId: null,
        metadata: { purpose: 'NICKNAME_REVIEW', lookup: 'MEMBER', matches: 0 },
      }),
    );
    expect(past.raised).toEqual([true]);
  });

  it('writes a code mail search as a view with no target and its number of requests, and counts it', async () => {
    const past = setup(BULK_TARGET_VIEW_LIMIT + 1);
    await past.audit.open(past.prisma, (_tx, _recordView, _recordEmptyLookup, recordCodeMail) =>
      recordCodeMail({ actor: VIEW.actor, purpose: 'SUPPORT_HANDLING', matches: 3 }),
    );
    expect(past.record).toHaveBeenCalledExactlyOnceWith(
      past.tx,
      expect.objectContaining({
        actorAccountId: 'account-1',
        action: 'TARGET_VIEW',
        targetType: 'USER_ACCOUNT',
        targetId: null,
        metadata: { purpose: 'SUPPORT_HANDLING', lookup: 'CODE_MAIL', matches: 3 },
      }),
    );
    expect(past.raised).toEqual([true]);
  });

  it('stops at a failed audit write: it neither counts nor raises the event', async () => {
    const failing = setup(BULK_TARGET_VIEW_LIMIT + 1, () =>
      Promise.reject(new Error('audit insert failed')),
    );
    await expect(failing.audit.record(failing.tx, VIEW)).rejects.toThrow('audit insert failed');
    expect(failing.count).not.toHaveBeenCalled();
    expect(await failing.bulkViews()).toBe(0);
  });
});
