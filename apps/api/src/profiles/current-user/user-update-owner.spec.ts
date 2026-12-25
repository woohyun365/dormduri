import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accountRowMethodMock } from '../../accounts/test-support/account-row.mock.js';
import { createUserUpdateOwner } from './user-update-owner.js';
import { currentUserErrors } from '../errors/current-user.errors.js';
import { DisplayIdentityNicknamePolicyService } from '../identity/display/display-identity-nickname-policy.service.js';

const authUser = {
  id: 'user-1',
  gender: 'M' as const,
  campus: 'CHUNCHEON' as const,
};

const USER = {
  id: 'user-1',
  email: 'student@kangwon.ac.kr',
  emailVerifiedAt: new Date('2026-05-01T00:00:00.000Z'),
  deletedAt: null,
  gender: 'M' as const,
  campus: 'CHUNCHEON' as const,
  displayIdentity: {
    userId: 'user-1',
    nickname: '기존닉네임',
    nicknameNormalized: '기존닉네임',
    nicknameChangedAt: null,
  },
  academicIdentity: {
    userId: 'user-1',
    collegeCode: 'CHUNCHEON_IT',
    birthYear: 2002,
  },
  dismissedNotices: [],
};

describe('UserUpdateOwner', () => {
  const prisma = {
    getDatabaseNow: vi.fn(),
    runSerializableTransaction: vi.fn(),
    userAccount: { findUnique: accountRowMethodMock() },
    userDisplayIdentity: { findUnique: vi.fn(), updateMany: vi.fn() },
    userDisplayIdentityNicknameChangeEvent: { create: vi.fn() },
  };
  const identityEditLock = { isLockedBySeason: vi.fn() };
  const moderationService = { validateNicknamePolicy: vi.fn() };
  const displayIdentityRepository = { findNicknameOwner: vi.fn() };
  const nicknamePolicy = new DisplayIdentityNicknamePolicyService(
    moderationService as never,
    displayIdentityRepository as never,
  );
  const replacedNickname = { assertNotReplaced: vi.fn() };
  const currentUserViewService = { buildCurrentUserResponse: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.getDatabaseNow.mockResolvedValue(new Date('2026-05-21T00:00:00.000Z'));
    prisma.userAccount.findUnique.seed.mockResolvedValue(USER);
    prisma.runSerializableTransaction.mockImplementation((callback: (tx: unknown) => unknown) =>
      Promise.resolve(callback(prisma)),
    );
    currentUserViewService.buildCurrentUserResponse.mockResolvedValue({ current: true });
    identityEditLock.isLockedBySeason.mockResolvedValue(false);
    moderationService.validateNicknamePolicy.mockResolvedValue(null);
    displayIdentityRepository.findNicknameOwner.mockResolvedValue(null);
    prisma.userDisplayIdentity.findUnique.mockResolvedValue(null);
    prisma.userDisplayIdentity.updateMany.mockResolvedValue({ count: 1 });
    prisma.userDisplayIdentityNicknameChangeEvent.create.mockResolvedValue({ id: 'event-1' });
  });

  it('no-op input은 transaction 없이 current-user response만 readback한다', async () => {
    const owner = createUserUpdateOwner({
      prisma: prisma as never,
      identityEditLock,
      nicknamePolicy,
      replacedNickname,
      currentUserViewService: currentUserViewService as never,
    });

    await expect(owner.updateCurrentUser(authUser, {})).resolves.toEqual({
      currentUser: { current: true },
      mutation: {
        displayIdentity: { attempted: false, changed: false, noOpReason: null },
        academicIdentity: { attempted: false, changed: false, noOpReason: null },
      },
    });

    expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
    expect(currentUserViewService.buildCurrentUserResponse).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'user-1' }),
      new Date('2026-05-21T00:00:00.000Z'),
    );
  });

  it('deleted user는 transaction 내부에서 기존 account deleted error를 유지한다', async () => {
    prisma.userAccount.findUnique.seed
      .mockResolvedValueOnce(USER)
      .mockResolvedValueOnce({ ...USER, deletedAt: new Date('2026-05-20T00:00:00.000Z') });
    const owner = createUserUpdateOwner({
      prisma: prisma as never,
      identityEditLock,
      nicknamePolicy,
      replacedNickname,
      currentUserViewService: currentUserViewService as never,
    });

    await expect(
      owner.updateCurrentUser(authUser, { displayIdentity: { nickname: '새닉네임' } }),
    ).rejects.toMatchObject({
      response: currentUserErrors.accountAlreadyDeleted().getResponse(),
    });

    expect(prisma.userDisplayIdentity.updateMany).not.toHaveBeenCalled();
  });
});
