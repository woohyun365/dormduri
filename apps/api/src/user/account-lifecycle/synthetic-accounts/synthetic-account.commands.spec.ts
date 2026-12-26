import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DisplayIdentityNicknamePolicyError } from '../../profiles/identity/display/display-identity-nickname-policy.service.js';
import {
  createSyntheticAccount,
  resetSyntheticAccountPassword,
  type CreateSyntheticAccountInput,
} from './synthetic-account.commands.js';

const PASSWORD_HASH = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaA';
const NOW = new Date('2026-12-11T00:00:00.000Z');

describe('synthetic account commands', () => {
  const tx = {
    userAccount: { create: vi.fn(), findUnique: vi.fn() },
    userPasswordCredential: { upsert: vi.fn() },
    authSession: { updateMany: vi.fn() },
    accountChangeEvent: { create: vi.fn() },
  };
  const prisma = {
    getDatabaseNow: vi.fn(),
    runSerializableTransaction: vi.fn(),
  };
  const nicknamePolicy = { validate: vi.fn() };
  const sessionEndSignal = { send: vi.fn() };
  const deps = { prisma, nicknamePolicy, sessionEndSignal } as never;

  const input: CreateSyntheticAccountInput = {
    kind: 'SYNTHETIC_UNATTENDED',
    email: 'success+cd-smoke@simulator.amazonses.com',
    nickname: '운영자점검1',
    gender: 'M',
    campus: 'CHUNCHEON',
    collegeCode: 'CHUNCHEON_IT',
    birthYear: 2000,
    passwordHash: PASSWORD_HASH,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.getDatabaseNow.mockResolvedValue(NOW);
    prisma.runSerializableTransaction.mockImplementation(
      (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    nicknamePolicy.validate.mockResolvedValue({
      ok: true,
      value: '운영자점검1',
      normalized: '운영자점검1',
      script: 'HANGUL',
    });
    tx.userAccount.create.mockResolvedValue({ id: 'created' });
    tx.accountChangeEvent.create.mockResolvedValue({ id: 'event-1' });
    tx.userPasswordCredential.upsert.mockResolvedValue({ userId: 'synthetic-1' });
    tx.authSession.updateMany.mockResolvedValue({ count: 2 });
  });

  describe('createSyntheticAccount', () => {
    it('계정·credential·기본 정보·identity와 system 행위자 변경 기록을 한 transaction에서 만든다', async () => {
      const { userId } = await createSyntheticAccount(deps, input);

      expect(nicknamePolicy.validate).toHaveBeenCalledWith('운영자점검1', {
        allowReservedTerms: true,
      });
      expect(prisma.runSerializableTransaction).toHaveBeenCalledTimes(1);
      expect(tx.userAccount.create).toHaveBeenCalledWith({
        data: {
          id: userId,
          email: 'success+cd-smoke@simulator.amazonses.com',
          emailNormalized: 'success+cd-smoke@simulator.amazonses.com',
          kind: 'SYNTHETIC_UNATTENDED',
          passwordCredential: { create: { passwordHash: PASSWORD_HASH } },
          profileBasics: { create: { gender: 'M', campus: 'CHUNCHEON' } },
          displayIdentity: {
            create: { nickname: '운영자점검1', nicknameNormalized: '운영자점검1' },
          },
          academicIdentity: { create: { collegeCode: 'CHUNCHEON_IT', birthYear: 2000 } },
        },
        select: { id: true },
      });
      expect(tx.accountChangeEvent.create).toHaveBeenCalledWith({
        data: {
          userId,
          type: 'SYNTHETIC_ACCOUNT_CREATED',
          actorType: 'SYSTEM',
          actorUserId: null,
          reason: null,
          metadata: { kind: 'SYNTHETIC_UNATTENDED' },
        },
        select: { id: true },
      });
    });

    it.each([
      ['회원 종류', { kind: 'MEMBER' as never }, 'NOT_SYNTHETIC_KIND'],
      ['대학 메일 주소', { email: 'student@kangwon.ac.kr' }, 'EMAIL_NOT_SIMULATOR'],
      ['simulator 실패 주소', { email: 'bounce@simulator.amazonses.com' }, 'EMAIL_NOT_SIMULATOR'],
      ['합성 계정 꼴이 아닌 닉네임', { nickname: '테스터' }, 'NICKNAME_NOT_SYNTHETIC'],
      ['숫자 두 자 닉네임', { nickname: '운영자점검12' }, 'NICKNAME_NOT_SYNTHETIC'],
      [
        '캠퍼스에 없는 단과대',
        { collegeCode: 'SAMCHEOK_ENGINEERING' },
        'ACADEMIC_IDENTITY_INVALID',
      ],
      ['catalog 밖 단과대', { collegeCode: 'UNKNOWN' }, 'ACADEMIC_IDENTITY_INVALID'],
      ['범위 밖 출생연도', { birthYear: 1800 }, 'ACADEMIC_IDENTITY_INVALID'],
      ['argon2id가 아닌 hash', { passwordHash: 'plain-password' }, 'PASSWORD_HASH_INVALID'],
    ])('%s 입력은 transaction 전에 거부한다', async (_label, override, reason) => {
      await expect(createSyntheticAccount(deps, { ...input, ...override })).rejects.toMatchObject({
        reason,
      });
      expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
    });

    it.each([
      ['ALREADY_TAKEN', 'NICKNAME_TAKEN'],
      ['MODERATION_REJECTED', 'NICKNAME_REJECTED'],
    ] as const)('닉네임 정책 거부 %s는 %s로 바꾼다', async (policyReason, reason) => {
      nicknamePolicy.validate.mockRejectedValue(
        new DisplayIdentityNicknamePolicyError(policyReason, 'rejected'),
      );

      await expect(createSyntheticAccount(deps, input)).rejects.toMatchObject({ reason });
      expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
    });

    it.each([
      ['emailNormalized', 'EMAIL_TAKEN'],
      ['nicknameNormalized', 'NICKNAME_TAKEN'],
    ])('같은 %s가 이미 있으면 %s로 거부한다', async (field, reason) => {
      tx.userAccount.create.mockRejectedValue(
        Object.assign(new Error('Unique constraint failed'), {
          code: 'P2002',
          meta: { target: [field] },
        }),
      );

      await expect(createSyntheticAccount(deps, input)).rejects.toMatchObject({ reason });
      expect(tx.accountChangeEvent.create).not.toHaveBeenCalled();
    });
  });

  describe('resetSyntheticAccountPassword', () => {
    const resetInput = {
      email: 'Success+cd-smoke@simulator.amazonses.com',
      passwordHash: PASSWORD_HASH,
    };

    it('합성 계정의 credential을 바꾸고 session을 끊고 system 행위자 변경 기록을 남긴다', async () => {
      tx.userAccount.findUnique.mockResolvedValue({
        id: 'synthetic-1',
        kind: 'SYNTHETIC_OWNER_CHECK',
        deletedAt: null,
      });

      await expect(resetSyntheticAccountPassword(deps, resetInput)).resolves.toEqual({
        userId: 'synthetic-1',
      });

      expect(tx.userAccount.findUnique).toHaveBeenCalledWith({
        where: { emailNormalized: 'success+cd-smoke@simulator.amazonses.com' },
        select: { id: true, kind: true, deletedAt: true },
      });
      expect(tx.userPasswordCredential.upsert).toHaveBeenCalledWith({
        where: { userId: 'synthetic-1' },
        create: { userId: 'synthetic-1', passwordHash: PASSWORD_HASH, passwordChangedAt: NOW },
        update: { passwordHash: PASSWORD_HASH, passwordChangedAt: NOW },
        select: { userId: true },
      });
      expect(tx.authSession.updateMany).toHaveBeenCalledWith({
        where: { userId: 'synthetic-1', revokedAt: null },
        data: { revokedAt: NOW },
      });
      expect(sessionEndSignal.send).toHaveBeenCalledExactlyOnceWith(tx, ['synthetic-1']);
      expect(tx.accountChangeEvent.create).toHaveBeenCalledWith({
        data: {
          userId: 'synthetic-1',
          type: 'SYNTHETIC_PASSWORD_RESET',
          actorType: 'SYSTEM',
          actorUserId: null,
          reason: null,
        },
        select: { id: true },
      });
    });

    it.each([
      ['없는 계정', null, 'ACCOUNT_NOT_FOUND'],
      [
        '탈퇴한 계정',
        { id: 'synthetic-1', kind: 'SYNTHETIC_UNATTENDED', deletedAt: NOW },
        'ACCOUNT_NOT_FOUND',
      ],
      ['회원 계정', { id: 'member-1', kind: 'MEMBER', deletedAt: null }, 'NOT_SYNTHETIC_ACCOUNT'],
    ])('%s은 바꾸지 않고 거부한다', async (_label, account, reason) => {
      tx.userAccount.findUnique.mockResolvedValue(account);

      await expect(resetSyntheticAccountPassword(deps, resetInput)).rejects.toMatchObject({
        reason,
      });
      expect(tx.userPasswordCredential.upsert).not.toHaveBeenCalled();
      expect(tx.authSession.updateMany).not.toHaveBeenCalled();
      expect(tx.accountChangeEvent.create).not.toHaveBeenCalled();
    });

    it('argon2id가 아닌 hash는 계정을 읽기 전에 거부한다', async () => {
      await expect(
        resetSyntheticAccountPassword(deps, { ...resetInput, passwordHash: 'plain' }),
      ).rejects.toMatchObject({ reason: 'PASSWORD_HASH_INVALID' });
      expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
    });
  });
});
