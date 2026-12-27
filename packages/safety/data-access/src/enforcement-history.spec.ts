import { describe, expect, it, vi } from 'vitest';
import { readCountedMeasures, type EnforcementHistoryClient } from './enforcement-history.js';

const NOW = new Date('2026-12-24T03:00:00.000Z');

function clientWith(sanctions: object[], contentMeasures: object[]) {
  const findSanctions = vi.fn((_query: unknown) => Promise.resolve(sanctions));
  const findContentMeasures = vi.fn((_query: unknown) => Promise.resolve(contentMeasures));
  const client = {
    sanction: { findMany: findSanctions },
    contentMeasure: { findMany: findContentMeasures },
  } as unknown as EnforcementHistoryClient;
  return { client, findSanctions, findContentMeasures };
}

describe('readCountedMeasures', () => {
  it('피드백과 되돌린 글은 세지 않고, 셀 것이 없는 회원은 빼고, 회원마다 나눈다', async () => {
    const { client } = clientWith(
      [
        { id: 'warning', targetUserId: 'member-1', kind: 'WARNING' },
        { id: 'feedback', targetUserId: 'member-2', kind: 'FEEDBACK' },
      ],
      [
        { id: 'restored', targetUserId: 'member-2', status: 'RESTORED' },
        { id: 'deleted', targetUserId: 'member-3', status: 'DELETED' },
      ],
    );

    await expect(
      readCountedMeasures(client, ['member-1', 'member-2', 'member-3'], NOW),
    ).resolves.toEqual([
      { userId: 'member-1', sanctions: [{ id: 'warning', kind: 'WARNING' }], contentMeasures: [] },
      {
        userId: 'member-3',
        sanctions: [],
        contentMeasures: [{ id: 'deleted', status: 'DELETED' }],
      },
    ]);
  });

  it('지난 3년의 취소하지 않은 조치만 읽는다', async () => {
    const { client, findSanctions, findContentMeasures } = clientWith([], []);
    const within = {
      targetUserId: { in: ['member-1'] },
      createdAt: { gte: new Date('2023-12-25T03:00:00.000Z') },
    };

    await expect(readCountedMeasures(client, ['member-1'], NOW)).resolves.toEqual([]);

    expect(findSanctions).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ...within, revokedAt: null } }),
    );
    expect(findContentMeasures).toHaveBeenCalledWith(expect.objectContaining({ where: within }));
  });
});
