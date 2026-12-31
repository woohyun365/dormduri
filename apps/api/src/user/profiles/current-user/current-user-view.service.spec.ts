import { describe, expect, it, vi } from 'vitest';
import { accountRowMethodMock } from '../../accounts/test-support/account-row.mock.js';
import { InternalServerErrorException } from '@nestjs/common';
import { SERVICE_INTRO_NOTICE_KEY } from '@repo/shared/current-user';
import { CurrentUserQuery } from './current-user.query.js';
import { CurrentUserViewService } from './current-user-view.service.js';
import {
  CurrentUserSeasonStatusRegistry,
  type CurrentUserSeasonStatus,
} from '../ports/current-user-season-status.port.js';

const NOW = new Date('2026-05-21T00:00:00.000Z');

function makeUser() {
  return {
    id: 'user-1',
    email: 'student@kangwon.ac.kr',
    emailVerifiedAt: new Date('2026-05-01T00:00:00.000Z'),
    deletedAt: null,
    gender: 'M' as const,
    campus: 'CHUNCHEON' as const,
    displayIdentity: {
      userId: 'user-1',
      nickname: '테스터',
      nicknameNormalized: '테스터',
      nicknameChangedAt: null,
      createdAt: new Date('2026-05-01T00:00:00.000Z'),
      updatedAt: new Date('2026-05-01T00:00:00.000Z'),
    },
    academicIdentity: {
      userId: 'user-1',
      collegeCode: 'CHUNCHEON_IT',
      birthYear: 2002,
      createdAt: new Date('2026-05-01T00:00:00.000Z'),
      updatedAt: new Date('2026-05-01T00:00:00.000Z'),
    },
    dismissedNotices: [],
  };
}

function makeSeasonStatus(
  overrides: Partial<CurrentUserSeasonStatus> = {},
): CurrentUserSeasonStatus {
  return {
    serviceState: { campusOperated: true, seasonState: 'SEASON_OPEN' },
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
    selection: { state: 'NOT_SELECTED', dormitoryId: null, source: 'SEASON_PARTICIPANT' },
    activeMatch: null,
    identityLockedBySeason: false,
    capabilities: {
      canEnterRoommateSearch: true,
      canCreateOrUpdateSeasonProfileDraft: true,
      canSelectDormitory: true,
      canFinalizeSeasonRegistration: false,
      canBookmark: false,
      canRequestMatch: false,
      canStartChat: false,
    },
    ...overrides,
  };
}

function makeRegisteredSeasonStatus() {
  const status = makeSeasonStatus();
  return makeSeasonStatus({
    identityLockedBySeason: true,
    seasonProfile: {
      ...status.seasonProfile,
      registered: true,
      profileState: 'REGISTRATION_FINALIZED',
      draftWritable: false,
      canSelectDormitory: false,
      canFinalizeRegistration: false,
    },
    capabilities: {
      ...status.capabilities,
      canCreateOrUpdateSeasonProfileDraft: false,
      canSelectDormitory: false,
      canFinalizeSeasonRegistration: false,
    },
  });
}

function createServiceTestKit() {
  const prisma = {
    getDatabaseNow: vi.fn(),
    userAccount: { findUnique: accountRowMethodMock() },
    // A member who never registered in a season and still has this year's college change.
    userAcademicIdentityChangeAllowance: { findUnique: vi.fn().mockResolvedValue(null) },
    season: { findFirst: vi.fn().mockResolvedValue({ academicYear: 2026 }) },
    seasonParticipant: { findMany: vi.fn().mockResolvedValue([]) },
    seasonParticipantProfileHistory: { findFirst: vi.fn().mockResolvedValue(null) },
  };
  const seasonStatusPort = { getCurrentUserSeasonStatus: vi.fn() };
  const seasonStatus = new CurrentUserSeasonStatusRegistry();
  seasonStatus.register(seasonStatusPort);
  const service = new CurrentUserViewService(
    prisma as never,
    new CurrentUserQuery(prisma as never),
    seasonStatus,
  );

  prisma.getDatabaseNow.mockResolvedValue(NOW);
  seasonStatusPort.getCurrentUserSeasonStatus.mockResolvedValue(makeSeasonStatus());

  return { service, prisma, seasonStatusPort };
}

describe('CurrentUserViewService identity invariant', () => {
  it('current-user는 display identity 없이 정상 response를 만들지 않고 invariant error를 던진다', async () => {
    const { service, prisma, seasonStatusPort } = createServiceTestKit();
    prisma.userAccount.findUnique.seed.mockResolvedValue({
      id: 'user-missing-display-identity',
      email: 'missing-display-identity@kangwon.ac.kr',
      emailVerifiedAt: new Date('2026-05-01T00:00:00.000Z'),
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: null,
      academicIdentity: {
        userId: 'user-missing-display-identity',
        collegeCode: 'CHUNCHEON_IT',
        birthYear: 2002,
        createdAt: new Date('2026-05-01T00:00:00.000Z'),
        updatedAt: new Date('2026-05-01T00:00:00.000Z'),
      },
      dismissedNotices: [],
    });

    try {
      await service.getCurrentUser({
        id: 'user-missing-display-identity',
        gender: 'M',
        campus: 'CHUNCHEON',
      });
      throw new Error('Expected current-user invariant violation');
    } catch (error) {
      expect(error).toBeInstanceOf(InternalServerErrorException);
      expect((error as InternalServerErrorException).getResponse()).toMatchObject({
        success: false,
        code: 'ACCOUNT_IDENTITY_INCOMPLETE',
        invariant: 'USER_DISPLAY_IDENTITY_REQUIRED',
        surface: 'current-user',
      });
    }

    expect(seasonStatusPort.getCurrentUserSeasonStatus).not.toHaveBeenCalled();
  });

  it('current-user는 academic identity 없이 정상 response를 만들지 않고 invariant error를 던진다', async () => {
    const { service, prisma, seasonStatusPort } = createServiceTestKit();
    prisma.userAccount.findUnique.seed.mockResolvedValue({
      ...makeUser(),
      id: 'user-missing-academic-identity',
      email: 'missing-academic-identity@kangwon.ac.kr',
      academicIdentity: null,
    });

    try {
      await service.getCurrentUser({
        id: 'user-missing-academic-identity',
        gender: 'M',
        campus: 'CHUNCHEON',
      });
      throw new Error('Expected current-user academic invariant violation');
    } catch (error) {
      expect(error).toBeInstanceOf(InternalServerErrorException);
      expect((error as InternalServerErrorException).getResponse()).toMatchObject({
        success: false,
        code: 'ACCOUNT_IDENTITY_INCOMPLETE',
        invariant: 'USER_ACADEMIC_IDENTITY_REQUIRED',
        surface: 'current-user',
      });
    }

    expect(seasonStatusPort.getCurrentUserSeasonStatus).not.toHaveBeenCalled();
  });
});

describe('CurrentUserViewService season composition boundary', () => {
  it('current-user는 season 상태 port 결과를 response shape에 조합한다', async () => {
    const { service, seasonStatusPort } = createServiceTestKit();

    const result = await service.buildCurrentUserResponse(makeUser(), NOW);

    expect(seasonStatusPort.getCurrentUserSeasonStatus).toHaveBeenCalledExactlyOnceWith({
      user: {
        id: 'user-1',
        emailVerifiedAt: new Date('2026-05-01T00:00:00.000Z'),
        gender: 'M',
        campus: 'CHUNCHEON',
        deletedAt: null,
      },
      now: NOW,
    });
    expect(result).toMatchObject({
      user: {
        id: 'user-1',
        email: 'student@kangwon.ac.kr',
        nickname: '테스터',
        gender: 'M',
        campus: 'CHUNCHEON',
      },
      displayIdentity: {
        userId: 'user-1',
        nickname: '테스터',
        nicknameSource: 'USER_DISPLAY_IDENTITY',
        nicknameChangedAt: null,
      },
      academicIdentity: {
        collegeCode: 'CHUNCHEON_IT',
        birthYear: 2002,
      },
      seasonProfile: {
        profileState: 'COMPLETE',
        canSelectDormitory: true,
        canFinalizeRegistration: false,
      },
      selection: {
        state: 'NOT_SELECTED',
        dormitoryId: null,
        source: 'SEASON_PARTICIPANT',
      },
      capabilities: {
        canEnterRoommateSearch: true,
        canCreateOrUpdateSeasonProfileDraft: true,
        canSelectDormitory: true,
        canFinalizeSeasonRegistration: false,
        canEditDisplayIdentity: true,
        displayIdentityEditUnavailableReasons: [],
        canBookmark: false,
        canRequestMatch: false,
        canStartChat: false,
      },
      serviceState: {
        campusOperated: true,
        seasonState: 'SEASON_OPEN',
      },
    });
  });

  it('registration 완료 current season 사용자는 display identity edit capability를 닫고 registration snapshot lock reason을 반환한다', async () => {
    const { service, seasonStatusPort } = createServiceTestKit();
    seasonStatusPort.getCurrentUserSeasonStatus.mockResolvedValueOnce(makeRegisteredSeasonStatus());

    const result = await service.buildCurrentUserResponse(makeUser(), NOW);

    expect(result.capabilities.canEditDisplayIdentity).toBe(false);
    expect(result.capabilities.displayIdentityEditUnavailableReasons).toEqual([
      'CURRENT_SEASON_REGISTRATION_LOCK',
    ]);
  });

  it('nickname cooldown은 registration 전 사용자 display identity edit capability reason으로만 반영된다', async () => {
    const { service } = createServiceTestKit();

    const result = await service.buildCurrentUserResponse(
      {
        ...makeUser(),
        displayIdentity: {
          ...makeUser().displayIdentity,
          nicknameChangedAt: new Date('2026-05-20T23:59:00.000Z'),
        },
      },
      NOW,
    );

    expect(result.capabilities.canEditDisplayIdentity).toBe(false);
    expect(result.capabilities.displayIdentityEditUnavailableReasons).toEqual([
      'NICKNAME_COOLDOWN_ACTIVE',
    ]);
  });

  it('active match가 있으면 match segment에 싣고, 없으면 비운다', async () => {
    const { service, seasonStatusPort } = createServiceTestKit();
    const activeMatch = { id: 'match-1' } as unknown as CurrentUserSeasonStatus['activeMatch'];

    const unmatched = await service.buildCurrentUserResponse(makeUser(), NOW);
    seasonStatusPort.getCurrentUserSeasonStatus.mockResolvedValueOnce(
      makeSeasonStatus({ activeMatch }),
    );
    const matched = await service.buildCurrentUserResponse(makeUser(), NOW);

    expect(unmatched.match).toEqual({ hasActiveMatch: false, activeMatch: null });
    expect(matched.match).toEqual({ hasActiveMatch: true, activeMatch });
  });

  it('public action capability는 season 상태 port가 준 값을 그대로 싣는다', async () => {
    const { service, seasonStatusPort } = createServiceTestKit();
    const status = makeRegisteredSeasonStatus();
    seasonStatusPort.getCurrentUserSeasonStatus.mockResolvedValueOnce({
      ...status,
      capabilities: {
        ...status.capabilities,
        canBookmark: true,
        canRequestMatch: false,
        canStartChat: true,
      },
    });

    const result = await service.buildCurrentUserResponse(makeUser(), NOW);

    expect(result.capabilities).toMatchObject({
      canBookmark: true,
      canRequestMatch: false,
      canStartChat: true,
      canEditAcademicIdentity: false,
      academicIdentityEditUnavailableReasons: ['CURRENT_SEASON_REGISTRATION_LOCK'],
    });
  });

  it('onboarding service-intro row가 없으면 dismissed=false/null을 반환한다', async () => {
    const { service } = createServiceTestKit();

    const result = await service.buildCurrentUserResponse(makeUser(), NOW);

    expect(result.onboarding.dismissedNotices).toEqual([
      {
        noticeKey: SERVICE_INTRO_NOTICE_KEY,
        dismissed: false,
        dismissedAt: null,
      },
    ]);
  });

  it('onboarding service-intro 상태는 season profile/registration segment와 독립이다', async () => {
    const { service, seasonStatusPort } = createServiceTestKit();
    seasonStatusPort.getCurrentUserSeasonStatus.mockResolvedValueOnce(makeRegisteredSeasonStatus());

    const result = await service.buildCurrentUserResponse(
      {
        ...makeUser(),
        dismissedNotices: [
          {
            noticeKey: SERVICE_INTRO_NOTICE_KEY,
            dismissedAt: new Date('2026-05-20T00:00:00.000Z'),
          },
        ],
      },
      NOW,
    );

    expect(result.seasonProfile.registered).toBe(true);
    expect(result.onboarding.dismissedNotices).toEqual([
      {
        noticeKey: SERVICE_INTRO_NOTICE_KEY,
        dismissed: true,
        dismissedAt: '2026-05-20T00:00:00.000Z',
      },
    ]);
  });

  it('current-user display identity는 season profile nickname snapshot과 섞지 않는다', async () => {
    const { service, seasonStatusPort } = createServiceTestKit();
    seasonStatusPort.getCurrentUserSeasonStatus.mockResolvedValueOnce(makeRegisteredSeasonStatus());

    const result = await service.buildCurrentUserResponse(
      {
        ...makeUser(),
        displayIdentity: {
          ...makeUser().displayIdentity,
          nickname: '계정닉네임',
          nicknameNormalized: '계정닉네임',
        },
      },
      NOW,
    );

    expect(result.user.nickname).toBe('계정닉네임');
    expect(result.displayIdentity).toMatchObject({
      nickname: '계정닉네임',
      nicknameSource: 'USER_DISPLAY_IDENTITY',
    });
  });
});
