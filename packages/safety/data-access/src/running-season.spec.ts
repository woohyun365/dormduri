import { describe, expect, it, vi } from 'vitest';
import { findRunningSeasonId, type RunningSeasonClient } from './running-season.js';

// 00:30 on January 2 in Korea, still January 1 in UTC.
const NOW = new Date('2027-01-01T15:30:00.000Z');
const TODAY = new Date('2027-01-02T00:00:00.000Z');

function fakeClient(running: readonly string[], joined: readonly string[] = []) {
  const seasons = vi.fn((_input: unknown) => Promise.resolve(running.map((id) => ({ id }))));
  const participations = vi.fn((_input: unknown) =>
    Promise.resolve(
      joined.map((seasonId) => ({
        id: `participant-of-${seasonId}`,
        seasonId,
        season: { seasonEndDate: TODAY },
      })),
    ),
  );
  const tx = {
    season: { findMany: seasons },
    seasonParticipant: { findMany: participations },
  } as unknown as RunningSeasonClient;
  return { seasons, participations, tx };
}

describe('findRunningSeasonId', () => {
  it('준비 시작일부터 끝나는 날까지를 한국 날짜로 본다', async () => {
    const { seasons, participations, tx } = fakeClient(['season-1']);

    expect(await findRunningSeasonId(tx, 'member-1', NOW)).toBe('season-1');
    expect(seasons).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { preparationStartDate: { lte: TODAY }, seasonEndDate: { gte: TODAY } },
      }),
    );
    expect(participations).not.toHaveBeenCalled();
  });

  it('진행 중인 시즌이 없으면 비운다', async () => {
    expect(await findRunningSeasonId(fakeClient([]).tx, 'member-1', NOW)).toBeNull();
  });

  it('여럿이면 회원이 참여한 시즌을, 참여한 시즌이 없으면 먼저 끝나는 시즌을 고른다', async () => {
    const running = ['ends-first', 'ends-later'];

    expect(await findRunningSeasonId(fakeClient(running, ['ends-later']).tx, 'member-1', NOW)).toBe(
      'ends-later',
    );
    expect(await findRunningSeasonId(fakeClient(running, ['gone']).tx, 'member-1', NOW)).toBe(
      'ends-first',
    );
  });
});
