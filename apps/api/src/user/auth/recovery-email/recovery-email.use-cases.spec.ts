import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '#platform/database/prisma.service.js';
import type { AuthAddressRecordEraser } from '../application/auth-address-record-eraser.service.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import type { AuthVerificationService } from '../verification/auth-verification.service.js';
import { AuthRecoveryEmailUseCases } from './recovery-email.use-cases.js';

const NOW = new Date('2026-12-20T03:00:00.000Z');
const member = { id: 'user-1', gender: 'F', campus: 'CHUNCHEON' } as AuthenticatedUserContext;
const context = { requestIp: '203.0.113.7' };

function grantFor(userId: string, purpose: 'RECOVERY_EMAIL' | 'FIND_EMAIL' = 'RECOVERY_EMAIL') {
  return {
    id: 'code-1',
    subjectKey: 'subject-key',
    purpose,
    eligibleUserId: userId,
    tokenHash: 'grant-hash',
    expiresAt: NOW,
  };
}

function setup(
  options: {
    loginEmail?: string;
    registered?: { userId: string; emailNormalized: string; deletedAt?: Date | null } | null;
    holder?: { userId: string } | null;
    current?: { emailNormalized: string } | null;
    verified?: boolean;
    grant?: ReturnType<typeof grantFor> | null;
    consumed?: number;
    /** Whether the member agreed when the code was asked for. */
    consented?: boolean;
    createError?: Error;
    findEmailUser?: { email: string; deletedAt: Date | null } | null;
  } = {},
) {
  const tx = {
    $queryRawTyped: vi.fn().mockResolvedValue([]),
    verificationCode: {
      updateMany: vi.fn().mockResolvedValue({ count: options.consumed ?? 1 }),
      findUnique: vi.fn().mockResolvedValue({ recoveryEmailConsent: options.consented ?? true }),
    },
    legalDocumentVersion: { findMany: vi.fn().mockResolvedValue([]) },
    userRecoveryEmail: {
      findUnique: vi.fn((args: { where: { userId?: string; emailNormalized?: string } }) => {
        if (args.where.userId) return Promise.resolve(options.current ?? null);
        if (options.findEmailUser !== undefined) {
          return Promise.resolve(
            options.findEmailUser && options.registered
              ? { userId: options.registered.userId, user: options.findEmailUser }
              : null,
          );
        }
        return Promise.resolve(options.holder ?? null);
      }),
      update: vi.fn().mockResolvedValue({}),
      create: vi.fn(() =>
        options.createError ? Promise.reject(options.createError) : Promise.resolve({}),
      ),
    },
  };
  const prisma = {
    getDatabaseNow: vi.fn().mockResolvedValue(NOW),
    runSerializableTransaction: vi.fn((operation: (client: typeof tx) => Promise<unknown>) =>
      operation(tx),
    ),
    userAccount: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ emailNormalized: options.loginEmail ?? 'member@kangwon.ac.kr' }),
    },
    userRecoveryEmail: {
      findUnique: vi.fn((args: { where: { userId?: string; emailNormalized?: string } }) => {
        const registered = options.registered ?? null;
        if (args.where.userId) {
          return Promise.resolve(
            registered && registered.userId === args.where.userId ? registered : null,
          );
        }
        return Promise.resolve(
          registered && registered.emailNormalized === args.where.emailNormalized
            ? { userId: registered.userId, user: { deletedAt: registered.deletedAt ?? null } }
            : null,
        );
      }),
    },
  };
  const verification = {
    maybeSendRecoveryEmailCode: vi.fn().mockResolvedValue({ success: true }),
    maybeSendFindEmailCode: vi.fn().mockResolvedValue({ success: true }),
    verifyBoundCode: vi
      .fn()
      .mockResolvedValue(
        options.verified === false
          ? { success: false, code: 'AUTH_VERIFICATION_CODE_INVALID' }
          : { success: true, verificationGrant: 'raw-grant', grantExpiresInSeconds: 600 },
      ),
    resolveVerificationGrant: vi
      .fn()
      .mockResolvedValue(options.grant === undefined ? grantFor('user-1') : options.grant),
    matchesVerificationGrantSubject: vi.fn().mockReturnValue(true),
  };
  const eraser = {
    eraseRecoveryAddressRecordsInTransaction: vi.fn().mockResolvedValue(undefined),
    eraseRecoveryEmailInTransaction: vi.fn().mockResolvedValue(true),
  };
  const useCases = new AuthRecoveryEmailUseCases(
    prisma as unknown as PrismaService,
    verification as unknown as AuthVerificationService,
    eraser as unknown as AuthAddressRecordEraser,
  );
  return { useCases, prisma, tx, verification, eraser };
}

describe('AuthRecoveryEmailUseCases', () => {
  describe('requestCode', () => {
    it.each(['someone@kangwon.ac.kr', 'Member@Kangwon.ac.kr'])(
      'refuses %s (a school address or the login email) before any code',
      async (email) => {
        const { useCases, verification } = setup();

        await expect(
          useCases.requestCode(member, { email, consent: true }, context),
        ).resolves.toMatchObject({ success: false, code: 'AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS' });
        expect(verification.maybeSendRecoveryEmailCode).not.toHaveBeenCalled();
      },
    );

    it('asks for consent on a first registration only', async () => {
      const first = setup();
      await expect(
        first.useCases.requestCode(member, { email: 'backup@example.com' }, context),
      ).resolves.toMatchObject({ success: false, code: 'AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED' });
      expect(first.verification.maybeSendRecoveryEmailCode).not.toHaveBeenCalled();

      const change = setup({
        registered: { userId: 'user-1', emailNormalized: 'old-backup@example.com' },
      });
      await expect(
        change.useCases.requestCode(member, { email: 'Backup@Example.com' }, context),
      ).resolves.toEqual({ success: true });
      expect(change.verification.maybeSendRecoveryEmailCode).toHaveBeenCalledWith(
        'backup@example.com',
        { userId: 'user-1', consented: false },
        context,
      );
    });

    it('keeps the consent of a first registration with its code', async () => {
      const { useCases, verification } = setup();

      await useCases.requestCode(member, { email: 'backup@example.com', consent: true }, context);

      expect(verification.maybeSendRecoveryEmailCode).toHaveBeenCalledWith(
        'backup@example.com',
        { userId: 'user-1', consented: true },
        context,
      );
    });
  });

  describe('save', () => {
    const request = { email: 'backup@example.com', code: '123456' };

    it('writes nothing for a wrong code or a grant issued for another member', async () => {
      for (const options of [{ verified: false }, { grant: grantFor('user-2') }, { grant: null }]) {
        const { useCases, prisma } = setup(options);

        await expect(useCases.save(member, request, context)).resolves.toMatchObject({
          success: false,
          code: 'AUTH_VERIFICATION_CODE_INVALID',
        });
        expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
      }
      const { verification } = setup();
      expect(verification.verifyBoundCode).not.toHaveBeenCalled();
    });

    it('checks the code bound to the member and consumes its grant in the writing transaction', async () => {
      const { useCases, verification, tx } = setup();

      await expect(useCases.save(member, request, context)).resolves.toEqual({
        success: true,
        email: 'backup@example.com',
        replaced: false,
      });
      expect(verification.verifyBoundCode).toHaveBeenCalledWith(
        'backup@example.com',
        'RECOVERY_EMAIL',
        '123456',
        'user-1',
        context,
      );
      expect(tx.verificationCode.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'code-1', consumedAt: null }) as unknown,
          data: { consumedAt: NOW },
        }),
      );
      expect(tx.userRecoveryEmail.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-1',
          email: 'backup@example.com',
          emailNormalized: 'backup@example.com',
          verifiedAt: NOW,
          consentedAt: NOW,
          consentPrivacyPolicyVersionId: null,
        },
      });
    });

    it('asks for consent instead of registering when the address being changed is gone', async () => {
      const { useCases, tx } = setup({ consented: false });

      await expect(useCases.save(member, request, context)).resolves.toMatchObject({
        success: false,
        code: 'AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED',
      });
      expect(tx.userRecoveryEmail.create).not.toHaveBeenCalled();
    });

    it('answers a used-up grant with the wrong-code failure', async () => {
      const { useCases, tx } = setup({ consumed: 0 });

      await expect(useCases.save(member, request, context)).resolves.toMatchObject({
        code: 'AUTH_VERIFICATION_CODE_INVALID',
      });
      expect(tx.userRecoveryEmail.create).not.toHaveBeenCalled();
    });

    it("refuses another account's address after the code, also when the unique index catches it", async () => {
      const held = setup({ holder: { userId: 'user-2' } });
      await expect(held.useCases.save(member, request, context)).resolves.toMatchObject({
        success: false,
        code: 'AUTH_RECOVERY_EMAIL_IN_USE',
      });
      expect(held.tx.userRecoveryEmail.create).not.toHaveBeenCalled();

      const raced = setup({
        createError: Object.assign(new Error('Unique constraint failed'), {
          code: 'P2002',
          meta: { target: ['emailNormalized'] },
        }),
      });
      await expect(raced.useCases.save(member, request, context)).resolves.toMatchObject({
        code: 'AUTH_RECOVERY_EMAIL_IN_USE',
      });
    });

    it('replaces the address and deletes what was kept under the earlier one in the same transaction', async () => {
      const { useCases, tx, eraser } = setup({
        holder: null,
        current: { emailNormalized: 'old-backup@example.com' },
      });

      await expect(useCases.save(member, request, context)).resolves.toEqual({
        success: true,
        email: 'backup@example.com',
        replaced: true,
      });
      expect(tx.userRecoveryEmail.update).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: {
          email: 'backup@example.com',
          emailNormalized: 'backup@example.com',
          verifiedAt: NOW,
        },
      });
      expect(eraser.eraseRecoveryAddressRecordsInTransaction).toHaveBeenCalledWith(
        tx,
        'old-backup@example.com',
      );
    });

    it('confirms the same address again without deleting anything', async () => {
      const { useCases, eraser } = setup({
        holder: { userId: 'user-1' },
        current: { emailNormalized: 'backup@example.com' },
      });

      await expect(useCases.save(member, request, context)).resolves.toMatchObject({
        replaced: false,
      });
      expect(eraser.eraseRecoveryAddressRecordsInTransaction).not.toHaveBeenCalled();
    });
  });

  it('remove deletes through the auth eraser in one transaction', async () => {
    const { useCases, eraser, tx } = setup();

    await expect(useCases.remove(member)).resolves.toEqual({ success: true });
    expect(eraser.eraseRecoveryEmailInTransaction).toHaveBeenCalledWith(tx, 'user-1');
  });

  describe('find email', () => {
    it.each([
      ['unregistered', null, null],
      [
        'withdrawn',
        { userId: 'user-9', emailNormalized: 'backup@example.com', deletedAt: NOW },
        null,
      ],
      ['registered', { userId: 'user-9', emailNormalized: 'backup@example.com' }, 'user-9'],
    ] as const)(
      'answers a %s address the same, binding the code to its owner',
      async (_case, registered, owner) => {
        const { useCases, verification } = setup({ registered });

        await expect(
          useCases.requestFindEmailCode({ email: 'Backup@Example.com' }, context),
        ).resolves.toEqual({ success: true });
        expect(verification.maybeSendFindEmailCode).toHaveBeenCalledWith(
          'backup@example.com',
          owner,
          context,
        );
      },
    );

    it('shows the login email once the code is right and its account still holds the address', async () => {
      const { useCases, verification } = setup({
        registered: { userId: 'user-9', emailNormalized: 'backup@example.com' },
        grant: grantFor('user-9', 'FIND_EMAIL'),
        findEmailUser: { email: 'owner@kangwon.ac.kr', deletedAt: null },
      });

      await expect(
        useCases.verifyFindEmail({ email: 'backup@example.com', code: '123456' }, context),
      ).resolves.toEqual({ success: true, loginEmail: 'owner@kangwon.ac.kr' });
      expect(verification.verifyBoundCode).toHaveBeenCalledWith(
        'backup@example.com',
        'FIND_EMAIL',
        '123456',
        'user-9',
        context,
      );
    });

    it('answers an unregistered address and an account gone meanwhile with the wrong-code failure', async () => {
      const unregistered = setup({ verified: false });
      await expect(
        unregistered.useCases.verifyFindEmail({ email: 'x@example.com', code: '123456' }, context),
      ).resolves.toMatchObject({ success: false, code: 'AUTH_VERIFICATION_CODE_INVALID' });
      expect(unregistered.verification.verifyBoundCode).toHaveBeenCalledWith(
        'x@example.com',
        'FIND_EMAIL',
        '123456',
        '',
        context,
      );

      const gone = setup({
        registered: { userId: 'user-9', emailNormalized: 'backup@example.com' },
        grant: grantFor('user-9', 'FIND_EMAIL'),
        findEmailUser: { email: 'owner@kangwon.ac.kr', deletedAt: NOW },
      });
      await expect(
        gone.useCases.verifyFindEmail({ email: 'backup@example.com', code: '123456' }, context),
      ).resolves.toMatchObject({ code: 'AUTH_VERIFICATION_CODE_INVALID' });
    });
  });
});
