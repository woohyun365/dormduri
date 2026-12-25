import { describe, expect, it, vi } from 'vitest';
import {
  replaceNicknameSnapshots,
  restoreNicknameSnapshots,
  type NicknameSnapshotClient,
} from './nickname-snapshots.js';

// 00:30 on 26 December in Korea.
const NOW = new Date('2026-12-25T15:30:00.000Z');
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const ORIGINAL = { nickname: 'NiceGuy', normalized: 'niceguy' };
const TEMPORARY = { nickname: '회원012345', normalized: '회원012345' };

const OPEN = { id: 'open', seasonId: 'season-open', season: { seasonEndDate: day('2026-12-26') } };
const ENDED = {
  id: 'ended',
  seasonId: 'season-ended',
  season: { seasonEndDate: day('2026-12-25') },
};

function fakeClient({
  participations = [OPEN, ENDED],
  holders = [] as string[],
  formerHolders = [] as string[],
  counts = [1, 1, 1],
} = {}) {
  const seasons = (ids: string[]) => ids.map((seasonId) => ({ seasonId }));
  const writes = (count = 0) => vi.fn((_input: unknown) => Promise.resolve({ count }));
  const fake = {
    seasonParticipant: {
      findMany: vi.fn(({ where }: { where: { userId: unknown } }) =>
        Promise.resolve<unknown[]>(where.userId === 'member-1' ? participations : seasons(holders)),
      ),
    },
    seasonParticipantProfile: { updateMany: writes(counts[0]) },
    seasonParticipantProfileHistory: {
      findMany: vi.fn(() => Promise.resolve(seasons(formerHolders))),
      updateMany: writes(counts[1]),
    },
    seasonMatchHistoryEntry: { updateMany: writes(counts[2]) },
  };
  const writtenTo = () =>
    fake.seasonParticipantProfile.updateMany.mock.calls.map(
      ([input]) => (input as { where: { participantId: { in: string[] } } }).where.participantId.in,
    );
  return { ...fake, writtenTo, tx: fake as unknown as NicknameSnapshotClient };
}

describe('replaceNicknameSnapshots', () => {
  const change = { userId: 'member-1', from: ORIGINAL, to: TEMPORARY, now: NOW };

  it('모든 시즌에서 같은 닉네임의 사본만 바꾼다', async () => {
    const fake = fakeClient();
    await expect(replaceNicknameSnapshots(fake.tx, change)).resolves.toBe(true);

    const where = {
      participantId: { in: ['open', 'ended'] },
      nicknameNormalizedSnapshot: 'niceguy',
    };
    const data = { nicknameSnapshot: '회원012345', nicknameNormalizedSnapshot: '회원012345' };
    expect(fake.seasonParticipantProfile.updateMany).toHaveBeenCalledExactlyOnceWith({
      where,
      data: { ...data, updatedAt: NOW },
    });
    expect(fake.seasonParticipantProfileHistory.updateMany).toHaveBeenCalledExactlyOnceWith({
      where,
      data,
    });
    expect(fake.seasonMatchHistoryEntry.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        counterpartParticipantId: { in: ['open', 'ended'] },
        counterpartNicknameSnapshot: { equals: 'NiceGuy', mode: 'insensitive' },
      },
      data: { counterpartNicknameSnapshot: '회원012345', updatedAt: NOW },
    });
  });

  it('바뀐 사본이 없으면 그렇다고 답한다', async () => {
    const { tx } = fakeClient({ counts: [0, 0, 0] });

    await expect(replaceNicknameSnapshots(tx, change)).resolves.toBe(false);
  });

  it('시즌에 참여한 적이 없으면 아무것도 쓰지 않는다', async () => {
    const fake = fakeClient({ participations: [] });

    await expect(replaceNicknameSnapshots(fake.tx, change)).resolves.toBe(false);
    expect(fake.writtenTo()).toEqual([]);
  });
});

describe('restoreNicknameSnapshots', () => {
  const change = { userId: 'member-1', from: TEMPORARY, to: ORIGINAL, now: NOW };

  it('원래 닉네임이 비어 있으면 모든 시즌에서 되돌린다', async () => {
    const fake = fakeClient();
    await restoreNicknameSnapshots(fake.tx, { ...change, originalTaken: false });

    expect(fake.writtenTo()).toEqual([['open', 'ended']]);
  });

  it('다른 회원이 원래 닉네임을 쓰면 한국 날짜로 끝난 시즌만 되돌린다', async () => {
    const fake = fakeClient();
    await restoreNicknameSnapshots(fake.tx, { ...change, originalTaken: true });

    expect(fake.writtenTo()).toEqual([['ended']]);
  });

  it.each([
    ['지금 프로필', { holders: ['season-ended'] }],
    ['지난 등록', { formerHolders: ['season-ended'] }],
  ])('끝난 시즌이라도 %s에 원래 닉네임인 다른 회원이 있으면 되돌리지 않는다', async (_n, state) => {
    const fake = fakeClient(state);

    await expect(
      restoreNicknameSnapshots(fake.tx, { ...change, originalTaken: true }),
    ).resolves.toBe(false);
    expect(fake.writtenTo()).toEqual([]);
  });
});
