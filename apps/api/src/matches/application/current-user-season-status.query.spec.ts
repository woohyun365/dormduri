import { describe, expect, it, vi } from 'vitest';
import { CurrentUserSeasonStatusRegistry } from '../../profiles/ports/current-user-season-status.port.js';
import {
  CurrentUserSeasonStatusQuery,
  CurrentUserSeasonStatusRegistration,
} from './current-user-season-status.query.js';

const NOW = new Date('2026-05-21T00:00:00.000Z');
const USER = {
  id: 'user-1',
  emailVerifiedAt: new Date('2026-05-01T00:00:00.000Z'),
  gender: 'M' as const,
  campus: 'CHUNCHEON' as const,
  deletedAt: null,
};

const seasonContext = {
  season: { id: 'season-1' },
  state: 'SEASON_OPEN',
  operatedDormitories: [
    { dormitoryId: 'dasan', isOperated: true, roomSelectionDate: '2026-06-01' },
  ],
  schedule: {
    preparationStart: '2026-05-01',
    matchingStart: '2026-05-10',
    matchingEnd: '2026-06-01',
    seasonEnd: '2026-06-15',
  },
} as const;

function makeSeasonSegment(overrides: Record<string, unknown> = {}) {
  return {
    participant: { id: 'participant-1' },
    seasonProfile: {
      hasCurrentSeason: true,
      hasParticipantRow: true,
      intent: 'UNDECIDED',
      registered: false,
      profileExists: true,
      profileState: 'COMPLETE',
      completion: {
        profileCompletionRequired: false,
        dormitorySelectionRequired: true,
        registrationUnavailable: true,
        registrationUnavailableReasons: ['DORMITORY_SELECTION_REQUIRED'],
      },
      draftWritable: true,
      canSelectDormitory: true,
      canFinalizeRegistration: false,
    },
    selection: {
      state: 'NOT_SELECTED',
      dormitoryId: null,
      source: 'SEASON_PARTICIPANT',
    },
    capabilities: {
      canCreateOrUpdateSeasonProfileDraft: true,
      canSelectDormitory: true,
      canFinalizeSeasonRegistration: false,
    },
    ...overrides,
  };
}

function makeRegisteredSegment() {
  const segment = makeSeasonSegment();
  return makeSeasonSegment({
    participant: {
      id: 'participant-1',
      participationIntent: 'REGISTERED',
      registeredAt: new Date('2026-05-10T00:00:00.000Z'),
      participantStatus: 'ACTIVE',
      dormitoryId: 'dasan',
      dormitorySelectionState: 'ASSIGNED',
      profile: { nicknameSnapshot: '시즌스냅샷', nicknameNormalizedSnapshot: '시즌스냅샷' },
    },
    seasonProfile: {
      ...segment.seasonProfile,
      registered: true,
      profileState: 'REGISTRATION_FINALIZED',
      draftWritable: false,
      canSelectDormitory: false,
      canFinalizeRegistration: false,
    },
    selection: { state: 'ASSIGNED', dormitoryId: 'dasan', source: 'SEASON_PARTICIPANT' },
    capabilities: {
      canCreateOrUpdateSeasonProfileDraft: false,
      canSelectDormitory: false,
      canFinalizeSeasonRegistration: false,
    },
  });
}

function createQueryTestKit() {
  const prisma = { campusMaster: { findUnique: vi.fn().mockResolvedValue({ isOperated: true }) } };
  const season = { getCurrentSeasonContext: vi.fn().mockResolvedValue(seasonContext) };
  const participationView = {
    buildCurrentUserSeasonParticipationSegment: vi.fn().mockResolvedValue(makeSeasonSegment()),
  };
  const seasonParticipants = {
    validateSeasonProfileCompleteness: vi.fn().mockReturnValue({ complete: true }),
  };
  const matchActiveView = {
    getCurrentActiveMatchSummaryForParticipant: vi.fn().mockResolvedValue(null),
  };
  const query = new CurrentUserSeasonStatusQuery(
    prisma as never,
    season as never,
    participationView as never,
    seasonParticipants as never,
    matchActiveView as never,
  );
  return { query, season, participationView, matchActiveView };
}

describe('CurrentUserSeasonStatusQuery', () => {
  it('시즌 참가 segment를 한 시각으로 읽어 서비스 상태·매칭 요약과 함께 돌려준다', async () => {
    const { query, participationView, matchActiveView } = createQueryTestKit();

    const result = await query.getCurrentUserSeasonStatus({ user: USER, now: NOW });

    expect(participationView.buildCurrentUserSeasonParticipationSegment).toHaveBeenCalledWith({
      user: USER,
      campusOperated: true,
      seasonState: 'SEASON_OPEN',
      seasonContext,
      now: NOW,
    });
    expect(matchActiveView.getCurrentActiveMatchSummaryForParticipant).toHaveBeenCalledWith(
      seasonContext,
      'participant-1',
      NOW,
    );
    const segment = makeSeasonSegment();
    expect(result).toEqual({
      serviceState: { campusOperated: true, seasonState: 'SEASON_OPEN' },
      seasonProfile: segment.seasonProfile,
      selection: segment.selection,
      activeMatch: null,
      identityLockedBySeason: false,
      capabilities: {
        canEnterRoommateSearch: true,
        ...segment.capabilities,
        canBookmark: false,
        canRequestMatch: false,
        canStartChat: false,
      },
    });
  });

  it('행동 capability는 segment가 준 값이 아니라 현재 사용자 capability 판정에서 온다', async () => {
    const { query, participationView } = createQueryTestKit();
    participationView.buildCurrentUserSeasonParticipationSegment.mockResolvedValue(
      makeSeasonSegment({
        capabilities: {
          canCreateOrUpdateSeasonProfileDraft: false,
          canSelectDormitory: false,
          canFinalizeSeasonRegistration: true,
        },
      }),
    );

    const result = await query.getCurrentUserSeasonStatus({ user: USER, now: NOW });

    expect(result.capabilities).toMatchObject({
      canCreateOrUpdateSeasonProfileDraft: true,
      canSelectDormitory: true,
      canFinalizeSeasonRegistration: false,
    });
  });

  it('등록을 마친 참가자는 identity 잠금과 공개 대상 행동을 열고 시즌 snapshot을 내보내지 않는다', async () => {
    const { query, participationView } = createQueryTestKit();
    participationView.buildCurrentUserSeasonParticipationSegment.mockResolvedValue(
      makeRegisteredSegment(),
    );

    const result = await query.getCurrentUserSeasonStatus({ user: USER, now: NOW });

    expect(result.identityLockedBySeason).toBe(true);
    expect(result.capabilities).toMatchObject({ canBookmark: true, canStartChat: true });
    expect(JSON.stringify(result)).not.toContain('시즌스냅샷');
  });

  it('active match가 있으면 요약을 싣고 공개 대상 행동을 닫는다', async () => {
    const { query, participationView, matchActiveView } = createQueryTestKit();
    participationView.buildCurrentUserSeasonParticipationSegment.mockResolvedValue(
      makeRegisteredSegment(),
    );
    const summary = { id: 'match-1' };
    matchActiveView.getCurrentActiveMatchSummaryForParticipant.mockResolvedValue(summary);

    const result = await query.getCurrentUserSeasonStatus({ user: USER, now: NOW });

    expect(result.activeMatch).toBe(summary);
    expect(result.capabilities).toMatchObject({ canBookmark: false, canStartChat: false });
  });

  it('participant row가 없거나 시즌이 없으면 match summary를 조회하지 않는다', async () => {
    const { query, season, participationView, matchActiveView } = createQueryTestKit();
    participationView.buildCurrentUserSeasonParticipationSegment.mockResolvedValue(
      makeSeasonSegment({ participant: null }),
    );

    const withoutParticipant = await query.getCurrentUserSeasonStatus({ user: USER, now: NOW });
    season.getCurrentSeasonContext.mockResolvedValue(null);
    const withoutSeason = await query.getCurrentUserSeasonStatus({ user: USER, now: NOW });

    expect(withoutParticipant.activeMatch).toBeNull();
    expect(withoutSeason).toMatchObject({
      serviceState: { campusOperated: true, seasonState: 'OFF_SEASON' },
      activeMatch: null,
      identityLockedBySeason: false,
    });
    expect(matchActiveView.getCurrentActiveMatchSummaryForParticipant).not.toHaveBeenCalled();
  });

  it('profiles가 정한 port에 구현을 등록한다', async () => {
    const registry = new CurrentUserSeasonStatusRegistry();
    const { query } = createQueryTestKit();
    new CurrentUserSeasonStatusRegistration(registry, query);

    await expect(
      registry.getCurrentUserSeasonStatus({ user: USER, now: NOW }),
    ).resolves.toMatchObject({ serviceState: { campusOperated: true } });
  });
});
