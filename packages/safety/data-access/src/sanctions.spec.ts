import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  imposeSanction,
  readMemberRestriction,
  type NewSanction,
  type SanctionClient,
} from './sanctions.js';

const NOW = new Date('2026-12-24T03:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1_000;
const later = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

const OPEN = [
  { id: 'participant-1', seasonId: 'season-1', season: { seasonEndDate: new Date('2027-02-28') } },
  { id: 'participant-2', seasonId: 'season-2', season: { seasonEndDate: new Date('2027-08-31') } },
];

const input = (change: Partial<NewSanction>): NewSanction => ({
  targetUserId: 'member-1',
  kind: 'WARNING',
  severity: 'MINOR',
  reason: 'SPAM_OR_AD',
  reportCaseId: 'report-1',
  seasonId: 'season-1',
  participantId: 'participant-1',
  restriction: 'HIDE',
  stepOverrideReason: null,
  operatorAuditEventId: 'audit-1',
  now: NOW,
  ...change,
});

describe('imposeSanction', () => {
  const create = vi.fn((_input: unknown) => Promise.resolve({ id: 'sanction-1' }));
  const createHolds = vi.fn((_input: unknown) => Promise.resolve({ count: 1 }));
  const updateParticipants = vi.fn((_input: unknown) => Promise.resolve({ count: 1 }));
  const findParticipants = vi.fn((_input: unknown) => Promise.resolve(OPEN));
  const tx = {
    sanction: { create },
    seasonParticipant: { findMany: findParticipants, updateMany: updateParticipants },
    participantVisibilityHold: {
      createMany: createHolds,
      findMany: vi.fn(() => Promise.resolve([])),
    },
  } as unknown as SanctionClient;

  beforeEach(() => {
    findParticipants.mockResolvedValue(OPEN);
  });

  it.each(['FEEDBACK', 'WARNING'] as const)(
    '%s은 끝 시각도 가림도 없이 기록만 남긴다',
    async (kind) => {
      await expect(imposeSanction(tx, input({ kind }))).resolves.toEqual({
        id: 'sanction-1',
        kind,
        startsAt: NOW,
        endsAt: null,
      });
      expect(createHolds).not.toHaveBeenCalled();
      expect(updateParticipants).not.toHaveBeenCalled();
    },
  );

  it('이용 제한은 신고된 참여 하나만, 그 시즌 마지막 날이 한국에서 끝날 때까지 막는다', async () => {
    const { endsAt } = await imposeSanction(
      tx,
      input({ kind: 'CONTENT_RESTRICTION', restriction: 'DEACTIVATE', seasonId: null }),
    );

    expect(endsAt).toEqual(new Date('2027-02-28T15:00:00.000Z'));
    expect(create.mock.calls).toMatchObject([
      [{ data: { participantId: 'participant-1', seasonId: 'season-1' } }],
    ]);
    expect(createHolds).toHaveBeenCalledExactlyOnceWith({
      data: [
        {
          sanctionId: 'sanction-1',
          participantId: 'participant-1',
          kind: 'DEACTIVATE',
          placedAt: NOW,
        },
      ],
    });
  });

  it.each(['participant-ended', null])(
    '신고된 참여가 끝난 시즌이거나 없으면(%s) 이용 제한을 쓰지 않는다',
    async (participantId) => {
      await expect(
        imposeSanction(tx, input({ kind: 'CONTENT_RESTRICTION', participantId })),
      ).rejects.toMatchObject({ code: 'PARTICIPATION_NOT_OPEN' });
      expect(create).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['SUSPENSION', 'MINOR', later(7)],
    ['SUSPENSION', 'MAJOR', later(30)],
    ['SUSPENSION', 'CRITICAL', null],
    ['PERMANENT_BAN', 'CRITICAL', null],
  ] as const)('%s(%s)은 끝나지 않은 시즌의 참여를 모두 숨긴다', async (kind, severity, endsAt) => {
    // 고른 가림 방식은 이용 제한에만 쓴다.
    await expect(
      imposeSanction(tx, input({ kind, severity, restriction: 'DEACTIVATE' })),
    ).resolves.toMatchObject({ endsAt });
    expect(createHolds).toHaveBeenCalledExactlyOnceWith({
      data: OPEN.map(({ id }) => ({
        sanctionId: 'sanction-1',
        participantId: id,
        kind: 'HIDE',
        placedAt: NOW,
      })),
    });
  });

  it('참여한 시즌이 모두 끝난 회원도 정지한다', async () => {
    findParticipants.mockResolvedValue([]);

    await expect(imposeSanction(tx, input({ kind: 'SUSPENSION' }))).resolves.toMatchObject({
      endsAt: later(7),
    });
    expect(createHolds).not.toHaveBeenCalled();
  });
});

describe('readMemberRestriction', () => {
  const read = (rows: readonly { kind: string; endsAt: Date | null }[]) => {
    const findMany = vi.fn((_input: unknown) => Promise.resolve(rows));
    const client = { sanction: { findMany } } as unknown as SanctionClient;
    return { answer: readMemberRestriction(client, 'member-1', NOW), findMany };
  };
  const suspension = (endsAt: Date | null) => ({ kind: 'SUSPENSION', endsAt });

  it.each([
    ['제재가 없으면 이용 중', [], { status: 'ACTIVE', until: null }],
    [
      '겹친 정지는 가장 늦은 끝까지',
      [suspension(later(30)), suspension(later(7))],
      { status: 'SUSPENDED', until: later(30) },
    ],
    [
      '끝이 없는 정지는 7일 정지를 더해도 끝이 없음',
      [suspension(null), suspension(later(7))],
      { status: 'SUSPENDED', until: null },
    ],
    [
      '영구 정지가 정지보다 먼저',
      [suspension(later(7)), { kind: 'PERMANENT_BAN', endsAt: null }],
      { status: 'BANNED', until: null },
    ],
  ])('%s', async (_name, rows, expected) => {
    await expect(read(rows).answer).resolves.toEqual(expected);
  });

  it('철회한 제재와 끝난 제재는 읽지 않는다', async () => {
    const { answer, findMany } = read([]);
    await answer;

    expect(findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: {
          targetUserId: 'member-1',
          kind: { in: ['SUSPENSION', 'PERMANENT_BAN'] },
          revokedAt: null,
          OR: [{ endsAt: null }, { endsAt: { gt: NOW } }],
        },
      }),
    );
  });
});
