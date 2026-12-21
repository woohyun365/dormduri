import {
  collegeCodeSchema,
  isCollegeAvailableForCampus,
  profileBirthYearSchema,
} from '@repo/profile-contract';
import type { Campus, Gender } from '@repo/database/enums';
import { randomUUID } from 'node:crypto';
import { appendAccountChangeEvent } from '../../accounts/events/account-change-event.writer.js';
import type { AccountSessionEndSignal } from '../../auth/sessions/account-session-end-signal.js';
import { normalizeAuthEmail } from '../../auth/domain/auth-email-identity.policy.js';
import type { PrismaService } from '../../platform/database/prisma.service.js';
import {
  isPrismaKnownRequestError,
  prismaErrorTargetIncludes,
} from '../../platform/database/prisma-error.js';
import {
  DisplayIdentityNicknamePolicyError,
  type DisplayIdentityNicknamePolicyService,
} from '../../profiles/identity/display/display-identity-nickname-policy.service.js';

export type SyntheticAccountKind = 'SYNTHETIC_UNATTENDED' | 'SYNTHETIC_OWNER_CHECK';

const SYNTHETIC_ACCOUNT_KINDS: readonly string[] = [
  'SYNTHETIC_UNATTENDED',
  'SYNTHETIC_OWNER_CHECK',
];

// The login address is an SES mailbox simulator success address (account rules: an exception to the university
// email rule). A label after `+` tells the synthetic accounts apart.
const SYNTHETIC_ACCOUNT_EMAIL = /^success(?:\+[a-z0-9-]{1,32})?@simulator\.amazonses\.com$/;

// The display name holds the reserved word `운영자` (profile-model) followed by one digit, so no member can hold it.
const SYNTHETIC_ACCOUNT_NICKNAME = /^운영자점검[0-9]$/;

// The caller hashes the password with the auth hash port; the command stores only an argon2id hash.
const SYNTHETIC_ACCOUNT_PASSWORD_HASH =
  /^\$argon2id\$v=\d+\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/;

export type SyntheticAccountCommandRejection =
  | 'NOT_SYNTHETIC_KIND'
  | 'EMAIL_NOT_SIMULATOR'
  | 'NICKNAME_NOT_SYNTHETIC'
  | 'NICKNAME_REJECTED'
  | 'ACADEMIC_IDENTITY_INVALID'
  | 'PASSWORD_HASH_INVALID'
  | 'EMAIL_TAKEN'
  | 'NICKNAME_TAKEN'
  | 'ACCOUNT_NOT_FOUND'
  | 'NOT_SYNTHETIC_ACCOUNT';

export class SyntheticAccountCommandError extends Error {
  constructor(readonly reason: SyntheticAccountCommandRejection) {
    super(`[SyntheticAccountCommand] ${reason}`);
    this.name = 'SyntheticAccountCommandError';
  }
}

export interface CreateSyntheticAccountInput {
  kind: SyntheticAccountKind;
  email: string;
  nickname: string;
  gender: Gender;
  campus: Campus;
  collegeCode: string;
  birthYear: number;
  passwordHash: string;
}

export interface ResetSyntheticAccountPasswordInput {
  email: string;
  passwordHash: string;
}

export interface SyntheticAccountCommandDeps {
  prisma: Pick<PrismaService, 'runSerializableTransaction' | 'getDatabaseNow'>;
  nicknamePolicy: Pick<DisplayIdentityNicknamePolicyService, 'validate'>;
  sessionEndSignal: Pick<AccountSessionEndSignal, 'send'>;
}

// Synthetic accounts (CD smoke, cron, Owner check; D-ADB10) do not sign up: this command creates one with the account,
// credential, profile basics and identities in one transaction and records the change with a system actor. The caller
// (an operations entry point) passes a hashed password; nothing here reads a raw password.
export async function createSyntheticAccount(
  deps: SyntheticAccountCommandDeps,
  input: CreateSyntheticAccountInput,
): Promise<{ userId: string }> {
  if (!SYNTHETIC_ACCOUNT_KINDS.includes(input.kind)) {
    throw new SyntheticAccountCommandError('NOT_SYNTHETIC_KIND');
  }
  const emailNormalized = normalizeAuthEmail(input.email);
  if (!SYNTHETIC_ACCOUNT_EMAIL.test(emailNormalized)) {
    throw new SyntheticAccountCommandError('EMAIL_NOT_SIMULATOR');
  }
  if (!SYNTHETIC_ACCOUNT_NICKNAME.test(input.nickname)) {
    throw new SyntheticAccountCommandError('NICKNAME_NOT_SYNTHETIC');
  }
  const collegeCode = collegeCodeSchema.safeParse(input.collegeCode);
  if (
    !collegeCode.success ||
    !isCollegeAvailableForCampus(input.campus, collegeCode.data) ||
    !profileBirthYearSchema.safeParse(input.birthYear).success
  ) {
    throw new SyntheticAccountCommandError('ACADEMIC_IDENTITY_INVALID');
  }
  assertPasswordHash(input.passwordHash);

  const nickname = await validateSyntheticNickname(deps, input.nickname);
  const userId = randomUUID();

  try {
    await deps.prisma.runSerializableTransaction(async (tx) => {
      await tx.userAccount.create({
        data: {
          id: userId,
          email: emailNormalized,
          emailNormalized,
          kind: input.kind,
          passwordCredential: { create: { passwordHash: input.passwordHash } },
          profileBasics: { create: { gender: input.gender, campus: input.campus } },
          displayIdentity: {
            create: { nickname: nickname.value, nicknameNormalized: nickname.normalized },
          },
          academicIdentity: {
            create: { collegeCode: collegeCode.data, birthYear: input.birthYear },
          },
        },
        select: { id: true },
      });
      await appendAccountChangeEvent(tx, {
        userId,
        type: 'SYNTHETIC_ACCOUNT_CREATED',
        actorType: 'SYSTEM',
        actorUserId: null,
        metadata: { kind: input.kind },
      });
    });
  } catch (error) {
    if (isPrismaKnownRequestError(error, 'P2002')) {
      if (prismaErrorTargetIncludes(error, 'emailNormalized')) {
        throw new SyntheticAccountCommandError('EMAIL_TAKEN');
      }
      if (prismaErrorTargetIncludes(error, 'nicknameNormalized')) {
        throw new SyntheticAccountCommandError('NICKNAME_TAKEN');
      }
    }
    throw error;
  }

  return { userId };
}

// Sets a new password hash on a synthetic account and ends its sessions, as a password reset does for a member. A
// member account (kind MEMBER) or a withdrawn account is refused: members reset through their own email.
export async function resetSyntheticAccountPassword(
  deps: SyntheticAccountCommandDeps,
  input: ResetSyntheticAccountPasswordInput,
): Promise<{ userId: string }> {
  assertPasswordHash(input.passwordHash);
  const emailNormalized = normalizeAuthEmail(input.email);
  const changedAt = await deps.prisma.getDatabaseNow();

  return deps.prisma.runSerializableTransaction(async (tx) => {
    const account = await tx.userAccount.findUnique({
      where: { emailNormalized },
      select: { id: true, kind: true, deletedAt: true },
    });
    if (!account || account.deletedAt) {
      throw new SyntheticAccountCommandError('ACCOUNT_NOT_FOUND');
    }
    if (!SYNTHETIC_ACCOUNT_KINDS.includes(account.kind)) {
      throw new SyntheticAccountCommandError('NOT_SYNTHETIC_ACCOUNT');
    }

    await tx.userPasswordCredential.upsert({
      where: { userId: account.id },
      create: {
        userId: account.id,
        passwordHash: input.passwordHash,
        passwordChangedAt: changedAt,
      },
      update: { passwordHash: input.passwordHash, passwordChangedAt: changedAt },
      select: { userId: true },
    });
    const revoked = await tx.authSession.updateMany({
      where: { userId: account.id, revokedAt: null },
      data: { revokedAt: changedAt },
    });
    if (revoked.count > 0) await deps.sessionEndSignal.send(tx, [account.id]);
    await appendAccountChangeEvent(tx, {
      userId: account.id,
      type: 'SYNTHETIC_PASSWORD_RESET',
      actorType: 'SYSTEM',
      actorUserId: null,
    });
    return { userId: account.id };
  });
}

function assertPasswordHash(passwordHash: string) {
  if (!SYNTHETIC_ACCOUNT_PASSWORD_HASH.test(passwordHash)) {
    throw new SyntheticAccountCommandError('PASSWORD_HASH_INVALID');
  }
}

async function validateSyntheticNickname(deps: SyntheticAccountCommandDeps, nickname: string) {
  try {
    return await deps.nicknamePolicy.validate(nickname, { allowReservedTerms: true });
  } catch (error) {
    if (!(error instanceof DisplayIdentityNicknamePolicyError)) {
      throw error;
    }
    throw new SyntheticAccountCommandError(
      error.reason === 'ALREADY_TAKEN' ? 'NICKNAME_TAKEN' : 'NICKNAME_REJECTED',
    );
  }
}
