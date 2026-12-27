import { describe, expect, it, vi } from 'vitest';
import { findCarriedAccountIds } from './account-carryovers.js';

describe('findCarriedAccountIds', () => {
  it('reads only the kept links of this account, and only the ids', async () => {
    const now = new Date('2026-12-27T00:00:00.000Z');
    const groupBy = vi.fn((_query: unknown) => Promise.resolve([{ withdrawnUserId: 'earlier' }]));
    const client = { accountCarryover: { groupBy } } as unknown as Parameters<
      typeof findCarriedAccountIds
    >[0];

    await expect(findCarriedAccountIds(client, 'current', now)).resolves.toEqual(['earlier']);

    expect(groupBy).toHaveBeenCalledWith({
      by: ['withdrawnUserId'],
      where: { currentUserId: 'current', keepUntil: { gt: now } },
    });
  });
});
