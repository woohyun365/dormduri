import type { Prisma } from '@repo/database/client';

export type SeasonRegistrationClient = Pick<
  Prisma.TransactionClient,
  'seasonParticipant' | 'seasonParticipantProfileHistory'
>;

export type MemberAcademicGrantClient = SeasonRegistrationClient &
  Pick<
    Prisma.TransactionClient,
    | 'userAccount'
    | 'userAcademicIdentityChangeAllowance'
    | 'userProfileBasics'
    | 'season'
    | 'accountChangeEvent'
  >;

/**
 * `COLLEGE`: one more college change. `BIRTH_YEAR`: one correction after the first season registration. `CAMPUS` (with a
 * college of the new campus) and `GENDER`: one correction of a value the member cannot change without a chance.
 */
export type MemberAcademicGrantKind = 'COLLEGE' | 'BIRTH_YEAR' | 'CAMPUS' | 'GENDER';

/**
 * - `MEMBER_NOT_FOUND`: no account has this id.
 * - `MEMBER_WITHDRAWN`: the withdrawal deleted the member's academic identity and its chances.
 * - `GRANT_NOT_NEEDED`: the member still has the chance, or can make the change without one.
 */
export type MemberAcademicGrantErrorCode =
  'MEMBER_NOT_FOUND' | 'MEMBER_WITHDRAWN' | 'GRANT_NOT_NEEDED';

/** The member the chance cannot be opened for. The caller's transaction must roll back, its audit row included. */
export class MemberAcademicGrantError extends Error {
  constructor(readonly code: MemberAcademicGrantErrorCode) {
    super(`member academic grant refused: ${code}`);
    this.name = 'MemberAcademicGrantError';
  }
}

export interface MemberAcademicGrant {
  readonly userId: string;
  readonly kind: MemberAcademicGrantKind;
  /** The admin audit row the caller wrote first in the same transaction. The member's record names no operator. */
  readonly operatorAuditEventId: string;
  /** Database time of the caller's transaction. */
  readonly now: Date;
}

/**
 * Opens one change of a member's own values, for an operator (docs/policies/profile-model.md PM-R51·PM-R52·PM-R171). The
 * member makes the change; this reads no college, birth year, campus or gender. The caller's transaction must be
 * Serializable and run again on a conflict: a withdrawal or another grant that overlaps then ends as a refusal here.
 */
export async function grantAcademicChange(
  tx: MemberAcademicGrantClient,
  { userId, kind, operatorAuditEventId, now }: MemberAcademicGrant,
): Promise<void> {
  const account = await tx.userAccount.findUnique({
    where: { id: userId },
    select: { deletedAt: true },
  });
  if (account === null) throw new MemberAcademicGrantError('MEMBER_NOT_FOUND');
  if (account.deletedAt !== null) throw new MemberAcademicGrantError('MEMBER_WITHDRAWN');

  if (!(await openChance(tx, userId, kind))) throw new MemberAcademicGrantError('GRANT_NOT_NEEDED');

  await tx.accountChangeEvent.create({
    data: {
      userId,
      type: 'ACADEMIC_CHANGE_GRANTED',
      actorType: 'ADMIN',
      operatorAuditEventId,
      createdAt: now,
    },
    select: { id: true },
  });
}

/**
 * Whether the member registered in a season, by the profile copy a registration leaves. From then on the member cannot
 * correct the birth year without a chance an operator opened.
 */
export async function hasSeasonRegistration(
  client: SeasonRegistrationClient,
  userId: string,
): Promise<boolean> {
  const participants = await client.seasonParticipant.findMany({
    where: { userId },
    select: { id: true },
  });
  if (participants.length === 0) return false;
  const registration = await client.seasonParticipantProfileHistory.findFirst({
    where: {
      source: 'SEASON_REGISTRATION',
      participantId: { in: participants.map(({ id }) => id) },
    },
    select: { id: true },
  });
  return registration !== null;
}

function openChance(
  tx: MemberAcademicGrantClient,
  userId: string,
  kind: MemberAcademicGrantKind,
): Promise<boolean> {
  switch (kind) {
    case 'COLLEGE':
      return openCollegeChange(tx, userId);
    case 'BIRTH_YEAR':
      return openBirthYearCorrection(tx, userId);
    case 'CAMPUS':
      return openBasicsCorrection(tx, userId, 'campusCorrectionRemaining');
    case 'GENDER':
      return openBasicsCorrection(tx, userId, 'genderCorrectionRemaining');
  }
}

/** The condition is in the write, so of two grants at once one finds the chance already open. */
async function openBasicsCorrection(
  tx: MemberAcademicGrantClient,
  userId: string,
  chance: 'campusCorrectionRemaining' | 'genderCorrectionRemaining',
): Promise<boolean> {
  const { count } = await tx.userProfileBasics.updateMany({
    where: { userId, [chance]: 0 },
    data: { [chance]: 1 },
  });
  return count === 1;
}

/** A member without a row has never changed the college, so the chance of the academic year is still there. */
async function openCollegeChange(tx: MemberAcademicGrantClient, userId: string): Promise<boolean> {
  const { count } = await tx.userAcademicIdentityChangeAllowance.updateMany({
    where: { userId, collegeChangeRemaining: 0 },
    data: { collegeChangeRemaining: 1, resetReason: 'OPERATOR_GRANT' },
  });
  return count === 1;
}

async function openBirthYearCorrection(
  tx: MemberAcademicGrantClient,
  userId: string,
): Promise<boolean> {
  if (!(await hasSeasonRegistration(tx, userId))) return false;
  const updated = await tx.userAcademicIdentityChangeAllowance.updateMany({
    where: { userId, birthYearCorrectionRemaining: 0 },
    data: { birthYearCorrectionRemaining: 1 },
  });
  if (updated.count === 1) return true;
  // No row, or one that still has the correction: the insert skips the second. The college columns say what a missing row
  // says, one change left.
  const created = await tx.userAcademicIdentityChangeAllowance.createMany({
    data: [
      {
        userId,
        academicYear: await lastRegisteredAcademicYear(tx, userId),
        collegeChangeRemaining: 1,
        birthYearCorrectionRemaining: 1,
        resetReason: 'INITIAL_CYCLE_ALLOWANCE',
      },
    ],
    skipDuplicates: true,
  });
  return created.count === 1;
}

async function lastRegisteredAcademicYear(
  tx: MemberAcademicGrantClient,
  userId: string,
): Promise<number> {
  const participants = await tx.seasonParticipant.findMany({
    where: { userId },
    select: { id: true, seasonId: true },
  });
  const registrations = await tx.seasonParticipantProfileHistory.findMany({
    where: {
      source: 'SEASON_REGISTRATION',
      participantId: { in: participants.map(({ id }) => id) },
    },
    select: { participantId: true },
  });
  const registered = new Set(registrations.map(({ participantId }) => participantId));
  const { academicYear } = await tx.season.findFirstOrThrow({
    where: {
      id: { in: participants.filter(({ id }) => registered.has(id)).map((row) => row.seasonId) },
    },
    orderBy: { academicYear: 'desc' },
    select: { academicYear: true },
  });
  return academicYear;
}
