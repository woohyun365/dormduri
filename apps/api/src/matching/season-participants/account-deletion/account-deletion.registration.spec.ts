import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { SeasonCarryoverSourceRegistry } from '#user/account-lifecycle/ports/account-carryover-source.port.js';
import { ParticipantEnforcementHoldSourceRegistry } from '#user/account-lifecycle/ports/account-deletion-hold-source.port.js';
import { AccountDeletionSeasonRegistry } from '#user/account-lifecycle/ports/account-deletion-season.port.js';
import { SEASON_CONTEXT_PORT } from '../../seasons/ports/season-context.port.js';
import { AccountDeletionSeasonQuery } from './account-deletion-season.query.js';
import { SeasonParticipantAccountDeletionRegistration } from './account-deletion.registration.js';

const NOW = new Date('2026-05-24T00:00:00.000Z');
const SINCE = new Date('2023-05-25T00:00:00.000Z');
const REGISTERED_ROW = {
  participationIntent: 'REGISTERED',
  registeredAt: NOW,
  declinedAt: null,
  dormitoryId: 'dasan',
  dormitorySelectionState: 'ASSIGNED',
  participantStatus: 'ACTIVE',
  hiddenByAdminAt: null,
  deactivatedAt: null,
  withdrawnAt: null,
};

async function createApp(context: unknown = null) {
  const getCurrentSeasonContext = vi.fn().mockResolvedValue(context);
  const app = await Test.createTestingModule({
    providers: [
      { provide: SEASON_CONTEXT_PORT, useValue: { getCurrentSeasonContext } },
      AccountDeletionSeasonRegistry,
      ParticipantEnforcementHoldSourceRegistry,
      SeasonCarryoverSourceRegistry,
      AccountDeletionSeasonQuery,
      SeasonParticipantAccountDeletionRegistration,
    ],
  }).compile();
  return {
    season: app.get(AccountDeletionSeasonRegistry),
    enforcement: app.get(ParticipantEnforcementHoldSourceRegistry),
    getCurrentSeasonContext,
  };
}

describe('SeasonParticipantAccountDeletionRegistration', () => {
  it('지금 시즌은 캠퍼스와 받은 시각으로 찾아 id·상태·끝나는 날만 넘긴다', async () => {
    const { season, getCurrentSeasonContext } = await createApp({
      state: 'SEASON_MATCHING',
      season: { id: 'season-1', name: '1학기' },
      schedule: { seasonEnd: '2026-06-30' },
    });

    await expect(season.findCurrentSeason('CHUNCHEON', NOW)).resolves.toEqual({
      id: 'season-1',
      state: 'SEASON_MATCHING',
      endDate: '2026-06-30',
    });
    expect(getCurrentSeasonContext).toHaveBeenCalledExactlyOnceWith('CHUNCHEON', NOW);
  });

  it('지금 시즌이 없으면 null이다', async () => {
    const { season } = await createApp();
    await expect(season.findCurrentSeason('CHUNCHEON', NOW)).resolves.toBeNull();
  });

  it.each([
    ['참여 기록이 없으면 null이다', null, null],
    ['등록을 마친 참여는 등록됨이다', REGISTERED_ROW, { registered: true, withdrawnAt: null }],
    [
      '작성 중인 참여는 등록되지 않음이다',
      {
        ...REGISTERED_ROW,
        participationIntent: 'UNDECIDED',
        registeredAt: null,
        dormitorySelectionState: 'SELECTED',
        participantStatus: 'DRAFT',
      },
      { registered: false, withdrawnAt: null },
    ],
    [
      '등록을 푼 참여는 푼 시각을 함께 넘긴다',
      { ...REGISTERED_ROW, participantStatus: 'WITHDRAWN', withdrawnAt: NOW },
      { registered: false, withdrawnAt: NOW },
    ],
  ])('%s', async (_, row, expected) => {
    const { season } = await createApp();
    const findUnique = vi.fn().mockResolvedValue(row);

    await expect(
      season.findParticipation({ seasonParticipant: { findUnique } } as never, {
        seasonId: 'season-1',
        userId: 'user-1',
      }),
    ).resolves.toEqual(expected);
    expect(findUnique).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: { seasonId_userId: { seasonId: 'season-1', userId: 'user-1' } },
      }),
    );
  });

  it.each([
    ['있으면', { id: 'participant-1' }, true],
    ['없으면', null, false],
  ])('기간 안에 운영자가 숨기거나 정지한 참여가 %s 그대로 답한다', async (_, row, expected) => {
    const { enforcement } = await createApp();
    const findFirst = vi.fn().mockResolvedValue(row);

    await expect(
      enforcement.hasHoldRecordTx({ seasonParticipant: { findFirst } } as never, {
        userId: 'user-1',
        since: SINCE,
        deletedAt: NOW,
      }),
    ).resolves.toBe(expected);
    expect(findFirst).toHaveBeenCalledExactlyOnceWith({
      where: {
        userId: 'user-1',
        OR: [{ hiddenByAdminAt: { gte: SINCE } }, { deactivatedAt: { gte: SINCE } }],
      },
      select: { id: true },
    });
  });
});
