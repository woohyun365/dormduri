import type { UpdateCurrentUserAcademicIdentityRequest } from '@repo/account-contract';
import { hasSeasonRegistration } from '@repo/account-data-access';
import type { Prisma } from '@repo/database/client';
import type { PrismaService } from '../../../platform/database/prisma.service.js';
import type {
  UserAcademicIdentityRecord,
  UserWithDisplayIdentityRecord,
} from '../../../accounts/records/user-with-display-identity.select.js';
import { currentUserErrors } from '../../errors/current-user.errors.js';

export interface ParsedAcademicIdentity {
  collegeCode: string;
  birthYear: number;
}

export type AcademicIdentityClient =
  | Pick<
      PrismaService,
      'userAcademicIdentity' | 'seasonParticipantProfileHistory' | 'seasonParticipant'
    >
  | Pick<
      Prisma.TransactionClient,
      'userAcademicIdentity' | 'seasonParticipantProfileHistory' | 'seasonParticipant'
    >;

export function parseAcademicIdentity(
  input: UpdateCurrentUserAcademicIdentityRequest,
): ParsedAcademicIdentity {
  return {
    collegeCode: input.collegeCode,
    birthYear: input.birthYear,
  };
}

export function assertAcademicIdentity(
  academicIdentity: UserWithDisplayIdentityRecord['academicIdentity'],
): UserAcademicIdentityRecord {
  if (!academicIdentity) {
    throw new Error('[CurrentUserService] user academic identity row is required');
  }
  return academicIdentity;
}

export function isSameAcademicIdentity(
  academicIdentity: UserAcademicIdentityRecord,
  parsedAcademicIdentity: ParsedAcademicIdentity,
) {
  return (
    academicIdentity.collegeCode === parsedAcademicIdentity.collegeCode &&
    academicIdentity.birthYear === parsedAcademicIdentity.birthYear
  );
}

export async function assertBirthYearEditableBeforeRegistration(
  client: AcademicIdentityClient,
  userId: string,
) {
  if (await hasSeasonRegistration(client, userId)) {
    throw currentUserErrors.academicBirthYearLockedAfterRegistration();
  }
}

export async function updateAcademicIdentity(
  client: AcademicIdentityClient,
  input: {
    userId: string;
    parsedAcademicIdentity: ParsedAcademicIdentity;
  },
) {
  await client.userAcademicIdentity.upsert({
    where: { userId: input.userId },
    create: {
      userId: input.userId,
      collegeCode: input.parsedAcademicIdentity.collegeCode,
      birthYear: input.parsedAcademicIdentity.birthYear,
    },
    update: {
      collegeCode: input.parsedAcademicIdentity.collegeCode,
      birthYear: input.parsedAcademicIdentity.birthYear,
    },
  });
}
