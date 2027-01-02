import { describe, expect, it, vi } from 'vitest';
import { findRunningSeasonId, type RunningSeasonClient } from './running-season.js';

// 00:30 on January 2 in Korea, still January 1 in UTC.
const NOW = new Date('2027-01-01T15:30:00.000Z');
const TODAY = new Date('2027-01-02T00:00:00.000Z');

const CHUNCHEON = { id: 'chuncheon-season', campusCode: 'CHUNCHEON' };
const SAMCHEOK = { id: 'samcheok-season', campusCode: 'SAMCHEOK' };

function fakeClient({
  running,
  joined = [],
  campus = null,
}: {
  readonly running: readonly { readonly id: string; readonly campusCode: string }[];
  readonly joined?: readonly string[];
  readonly campus?: string | null;
}) {
  const seasons = vi.fn((_input: unknown) => Promise.resolve(running));
  const basics = vi.fn((_input: unknown) => Promise.resolve(campus === null ? null : { campus }));
  const tx = {
    season: { findMany: seasons },
    seasonParticipant: {
      findMany: () =>
        Promise.resolve(
          joined.map((seasonId) => ({
            id: `participant-of-${seasonId}`,
            seasonId,
            season: { seasonEndDate: TODAY },
          })),
        ),
    },
    userProfileBasics: { findUnique: basics },
  } as unknown as RunningSeasonClient;
  return { seasons, basics, tx };
}

const seasonOf = (input: Parameters<typeof fakeClient>[0]) =>
  findRunningSeasonId(fakeClient(input).tx, 'member-1', NOW);

describe('findRunningSeasonId', () => {
  it('준비 시작일부터 끝나는 날까지를 한국 날짜로 본다', async () => {
    const { seasons, tx } = fakeClient({ running: [CHUNCHEON], campus: 'CHUNCHEON' });

    expect(await findRunningSeasonId(tx, 'member-1', NOW)).toBe(CHUNCHEON.id);
    expect(seasons).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { preparationStartDate: { lte: TODAY }, seasonEndDate: { gte: TODAY } },
      }),
    );
  });

  it('진행 중인 시즌이 없으면 비운다', async () => {
    expect(await seasonOf({ running: [], joined: ['gone'], campus: 'CHUNCHEON' })).toBeNull();
  });

  it('회원이 참여한 진행 중인 시즌이 회원 캠퍼스의 시즌보다 먼저다', async () => {
    expect(
      await seasonOf({
        running: [CHUNCHEON, SAMCHEOK],
        joined: [SAMCHEOK.id],
        campus: 'CHUNCHEON',
      }),
    ).toBe(SAMCHEOK.id);
  });

  it('참여한 시즌이 없으면 먼저 끝나는 시즌이 아니라 회원 캠퍼스의 시즌이다', async () => {
    const { basics, tx } = fakeClient({
      running: [CHUNCHEON, SAMCHEOK],
      joined: ['gone'],
      campus: 'SAMCHEOK',
    });

    expect(await findRunningSeasonId(tx, 'member-1', NOW)).toBe(SAMCHEOK.id);
    // The operator role may read these two columns of the table and no other.
    expect(basics).toHaveBeenCalledWith({
      where: { userId: 'member-1' },
      select: { campus: true },
    });
  });

  it('다른 캠퍼스의 시즌만 진행 중이면 비운다', async () => {
    expect(await seasonOf({ running: [CHUNCHEON], campus: 'SAMCHEOK' })).toBeNull();
  });

  it('회원의 캠퍼스를 모르면 비운다', async () => {
    expect(await seasonOf({ running: [CHUNCHEON] })).toBeNull();
  });
});
