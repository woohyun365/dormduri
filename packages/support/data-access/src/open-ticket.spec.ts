import { describe, expect, it, vi } from 'vitest';
import { moveOpenSupportTickets, readOpenSupportTickets } from './open-ticket.js';

const now = new Date('2026-12-31T03:00:00.000Z');
const ticket = (id: string, statusChangedAt: string) => ({
  id,
  status: 'OPEN' as const,
  statusChangedAt: new Date(statusChangedAt),
});

describe('open support tickets', () => {
  it('회원의 그 분류와 대상 가운데 해결되거나 닫히지 않은 것만 읽는다', async () => {
    const findMany = vi.fn(() => Promise.resolve([]));
    const of = {
      requesterUserId: 'member-1',
      category: 'PRIVACY_REQUEST',
      relatedEntityId: 'a-thing',
    } as const;
    await readOpenSupportTickets({ supportTicket: { findMany } } as never, of);
    expect(findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: { ...of, status: { in: ['OPEN', 'WAITING_USER', 'WAITING_OPERATOR'] } },
      }),
    );
  });

  it.each([
    ['지금이 앞 시각들보다 늦으면 지금', '2026-12-31T02:00:00.000Z', now.toISOString()],
    ['앞 시각이 더 늦으면 그 바로 뒤', '2026-12-31T03:00:05.000Z', '2026-12-31T03:00:05.001Z'],
  ])('모두 한 시각으로 옮기고 상태는 두고: %s', async (_, latest, stamp) => {
    const updateMany = vi.fn(() => Promise.resolve({ count: 2 }));
    const moved = await moveOpenSupportTickets(
      { supportTicket: { updateMany } } as never,
      [ticket('t1', latest), ticket('t2', '2026-12-30T00:00:00.000Z')],
      now,
    );
    expect(moved.toISOString()).toBe(stamp);
    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: { in: ['t1', 't2'] } },
      data: { statusChangedAt: moved, updatedAt: now },
    });
  });

  it('옮길 문의가 없으면 지금을 돌려준다', async () => {
    const updateMany = vi.fn(() => Promise.resolve({ count: 0 }));
    await expect(
      moveOpenSupportTickets({ supportTicket: { updateMany } } as never, [], now),
    ).resolves.toEqual(now);
  });
});
