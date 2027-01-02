import { describe, expect, it, vi } from 'vitest';
import {
  deleteHiddenContent,
  hideContent,
  recordNicknameMeasure,
  restoreContent,
  type ContentMeasureClient,
  type NewContentMeasure,
} from './content-measures.js';

const NOW = new Date('2026-12-24T03:00:00.000Z');
const HIDDEN_AT = new Date('2026-11-24T03:00:00.000Z');

function fakeClient({
  intro = '소개',
  written = 1,
  closed = 1,
  targetType = 'SEASON_PROFILE_INTRO',
} = {}) {
  const writes = (count: number) => vi.fn((_input: unknown) => Promise.resolve({ count }));
  const fake = {
    contentMeasure: {
      create: vi.fn((_input: unknown) => Promise.resolve({ id: 'measure-1' })),
      updateMany: writes(closed),
      findUnique: vi.fn(() =>
        Promise.resolve({
          id: 'measure-1',
          targetUserId: 'member-1',
          targetType,
          targetId: 'target-1',
          hiddenAt: HIDDEN_AT,
        }),
      ),
      findUniqueOrThrow: vi.fn(() =>
        Promise.resolve({ targetType, targetId: 'target-1', hiddenAt: HIDDEN_AT }),
      ),
    },
    seasonParticipantProfile: {
      findUnique: vi.fn(() => Promise.resolve({ intro })),
      updateMany: writes(written),
    },
    seasonParticipantProfileHistory: { updateMany: writes(2) },
    matchRequest: { updateMany: writes(written) },
  };
  return { ...fake, tx: fake as unknown as ContentMeasureClient };
}

const measure = (targetType: NewContentMeasure['targetType']): NewContentMeasure => ({
  targetType,
  targetId: 'target-1',
  targetUserId: 'member-1',
  seasonId: 'season-1',
  reason: 'SPAM_OR_AD',
  reportCaseId: 'report-1',
  operatorAuditEventId: 'audit-1',
  now: NOW,
});

describe('hideContent', () => {
  it('소개와 같은 글이 든 사본을 함께 숨기고, 이의 30일 뒤를 삭제 기한으로 적는다', async () => {
    const fake = fakeClient();
    await expect(hideContent(fake.tx, measure('SEASON_PROFILE_INTRO'))).resolves.toEqual({
      id: 'measure-1',
    });

    const where = { participantId: 'target-1', intro: '소개', introHiddenAt: null };
    expect(fake.seasonParticipantProfile.updateMany).toHaveBeenCalledExactlyOnceWith({
      where,
      data: { introHiddenAt: NOW, updatedAt: NOW },
    });
    expect(fake.seasonParticipantProfileHistory.updateMany).toHaveBeenCalledExactlyOnceWith({
      where,
      data: { introHiddenAt: NOW },
    });
    expect(fake.contentMeasure.create.mock.calls).toMatchObject([
      [
        {
          data: {
            hiddenAt: NOW,
            deletionDueAt: new Date('2027-01-23T03:00:00.000Z'),
          },
        },
      ],
    ]);
  });

  it.each([
    ['빈 소개', 'SEASON_PROFILE_INTRO', { intro: '' }],
    ['이미 숨겼거나 그 사이 바뀐 소개', 'SEASON_PROFILE_INTRO', { written: 0 }],
    ['없거나 이미 숨긴 메모', 'MATCH_REQUEST_NOTE', { written: 0 }],
  ] as const)('%s에는 임시조치를 쓰지 않는다', async (_name, targetType, state) => {
    const fake = fakeClient(state);

    await expect(hideContent(fake.tx, measure(targetType))).rejects.toMatchObject({
      code: 'TEXT_NOT_HIDEABLE',
    });
    expect(fake.contentMeasure.create).not.toHaveBeenCalled();
    expect(fake.seasonParticipantProfileHistory.updateMany).not.toHaveBeenCalled();
  });
});

describe('닉네임 조치', () => {
  const texts = (fake: ReturnType<typeof fakeClient>) => [
    ...fake.seasonParticipantProfile.updateMany.mock.calls,
    ...fake.seasonParticipantProfileHistory.updateMany.mock.calls,
    ...fake.matchRequest.updateMany.mock.calls,
  ];

  it('닉네임을 바꾼 이력을 대상으로 이의 30일 뒤를 확정 기한으로 적고, 글은 가리지 않는다', async () => {
    const fake = fakeClient();
    await expect(
      recordNicknameMeasure(fake.tx, {
        nicknameChangeId: 'change-1',
        seasonId: 'season-1',
        targetUserId: 'member-1',
        reason: 'HATE_OR_DISCRIMINATION',
        operatorAuditEventId: 'audit-1',
        now: NOW,
      }),
    ).resolves.toEqual({ id: 'measure-1' });

    expect(fake.contentMeasure.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        targetType: 'NICKNAME',
        targetId: 'change-1',
        seasonId: 'season-1',
        reportCaseId: null,
        targetUserId: 'member-1',
        reason: 'HATE_OR_DISCRIMINATION',
        hiddenAt: NOW,
        deletionDueAt: new Date('2027-01-23T03:00:00.000Z'),
        operatorAuditEventId: 'audit-1',
        createdAt: NOW,
      },
      select: { id: true },
    });
    expect(texts(fake)).toEqual([]);
  });

  it.each([
    ['확정', (tx: ContentMeasureClient) => deleteHiddenContent(tx, { id: 'measure-1', now: NOW })],
    [
      '복원',
      (tx: ContentMeasureClient) =>
        restoreContent(tx, {
          id: 'measure-1',
          reason: '다른 뜻으로 쓴 말',
          operatorAuditEventId: 'audit-2',
          now: NOW,
        }),
    ],
  ])('%s은 조치만 닫고 어느 글도 건드리지 않는다', async (_name, close) => {
    const fake = fakeClient({ targetType: 'NICKNAME' });
    await expect(close(fake.tx)).resolves.toBeTruthy();
    expect(fake.contentMeasure.updateMany).toHaveBeenCalledOnce();
    expect(texts(fake)).toEqual([]);
  });
});

describe('deleteHiddenContent', () => {
  it('그 조치가 숨긴 소개와 사본만 지우고 가림 표시를 뗀다', async () => {
    const fake = fakeClient();
    await expect(deleteHiddenContent(fake.tx, { id: 'measure-1', now: NOW })).resolves.toBe(true);

    expect(fake.contentMeasure.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'measure-1', status: 'HIDDEN' },
      data: { status: 'DELETED', closedAt: NOW },
    });
    // 숨긴 시각이 같은 글만 그 조치의 것이다. 회원이 새로 쓴 글은 남는다.
    const where = { participantId: 'target-1', introHiddenAt: HIDDEN_AT };
    expect(fake.seasonParticipantProfile.updateMany).toHaveBeenCalledExactlyOnceWith({
      where,
      data: { intro: '', introHiddenAt: null, updatedAt: NOW },
    });
    expect(fake.seasonParticipantProfileHistory.updateMany).toHaveBeenCalledExactlyOnceWith({
      where,
      data: { intro: '', introHiddenAt: null },
    });
  });

  it('메모는 값을 비운다', async () => {
    const fake = fakeClient({ targetType: 'MATCH_REQUEST_NOTE' });
    await deleteHiddenContent(fake.tx, { id: 'measure-1', now: NOW });

    expect(fake.matchRequest.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'target-1', noteHiddenAt: HIDDEN_AT },
      data: { note: null, noteHiddenAt: null },
    });
  });

  it('되살렸거나 이미 지운 조치면 글을 건드리지 않는다', async () => {
    const fake = fakeClient({ closed: 0 });

    await expect(deleteHiddenContent(fake.tx, { id: 'measure-1', now: NOW })).resolves.toBe(false);
    expect(fake.seasonParticipantProfile.updateMany).not.toHaveBeenCalled();
  });
});
