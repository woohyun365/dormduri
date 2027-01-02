import type { CorrectProfileBasicsRequest } from '@repo/account-contract';
import type { Prisma } from '@repo/database/client';
import { appendAccountChangeEvent } from '../../../accounts/events/account-change-event.writer.js';
import type { UserWithDisplayIdentityRecord } from '../../../accounts/records/user-with-display-identity.select.js';
import { currentUserErrors } from '../../errors/current-user.errors.js';
import type { IdentityEditLockPort } from '../../ports/identity-edit-lock.port.js';
import type { UnregisteredParticipationPort } from '../../ports/unregistered-participation.port.js';
import { recordAcademicIdentityChangeAuditTx } from '../academic/academic-identity-audit.repository.js';
import { assertAcademicIdentity } from '../academic/academic-identity.repository.js';

export interface CorrectProfileBasicsDeps {
  identityEditLock: IdentityEditLockPort;
  unregisteredParticipation: UnregisteredParticipationPort;
}

/**
 * The member's own correction of the campus or the gender with the chance an operator opened (docs/policies/profile-model.md
 * PM-R171, PM-R172), in the caller's Serializable transaction: a refusal at any step gives the chance back. The value the
 * member has already (a campus with its college) uses no chance, so a save sent again after a lost answer succeeds.
 */
export async function correctProfileBasicsTx(
  tx: Prisma.TransactionClient,
  deps: CorrectProfileBasicsDeps,
  input: {
    user: UserWithDisplayIdentityRecord;
    correction: CorrectProfileBasicsRequest;
    now: Date;
  },
): Promise<void> {
  const { user, correction, now } = input;
  const assertSeasonAllows = async () => {
    if (await deps.identityEditLock.isLockedBySeason(tx, user, now)) {
      throw currentUserErrors.profileBasicsLockedByRegistration();
    }
  };

  if ('gender' in correction) {
    const { gender } = correction;
    if (gender === user.gender) return;
    assertChanceUsed(
      await tx.userProfileBasics.updateMany({
        where: { userId: user.id, genderCorrectionRemaining: 1 },
        data: { gender, genderCorrectionRemaining: 0 },
      }),
    );
    await assertSeasonAllows();
    await deps.unregisteredParticipation.followGender(tx, { userId: user.id, gender, now });
    await recordCorrection(tx, user.id, 'GENDER_CORRECTED');
    return;
  }

  const { campus, collegeCode } = correction;
  if (campus === user.campus) {
    // The campus chance moves the member to another campus; it is no chance for another college of the same one.
    if (collegeCode === user.academicIdentity?.collegeCode) return;
    throw currentUserErrors.profileBasicsGrantRequired();
  }
  assertChanceUsed(
    await tx.userProfileBasics.updateMany({
      where: { userId: user.id, campusCorrectionRemaining: 1 },
      data: { campus, campusCorrectionRemaining: 0 },
    }),
  );
  // The lock is of the season of the campus the member leaves, which `user` still names.
  await assertSeasonAllows();
  await moveToCollege(tx, user, { campus, collegeCode, now });
  await recordCorrection(tx, user.id, 'CAMPUS_CORRECTED');
}

function assertChanceUsed({ count }: Prisma.BatchPayload) {
  if (count !== 1) throw currentUserErrors.profileBasicsGrantRequired();
}

/** The college of the new campus. It is part of the campus correction, so the college change of the year stays. */
async function moveToCollege(
  tx: Prisma.TransactionClient,
  user: UserWithDisplayIdentityRecord,
  next: {
    campus: UserWithDisplayIdentityRecord['campus'];
    collegeCode: string;
    now: Date;
  },
) {
  const previous = assertAcademicIdentity(user.academicIdentity);
  const college = await tx.collegeMaster.findFirst({
    where: { code: next.collegeCode, campusCode: next.campus, isActive: true },
    select: { code: true },
  });
  if (!college) throw currentUserErrors.academicCollegeUnavailable();
  await tx.userAcademicIdentity.update({
    where: { userId: user.id },
    data: { collegeCode: college.code },
    select: { userId: true },
  });
  await recordAcademicIdentityChangeAuditTx(tx, {
    userId: user.id,
    reason: 'USER_CORRECTION',
    actorId: user.id,
    previousCollegeCode: previous.collegeCode,
    nextCollegeCode: college.code,
    previousBirthYear: previous.birthYear,
    nextBirthYear: previous.birthYear,
    changedAt: next.now,
  });
}

function recordCorrection(
  tx: Prisma.TransactionClient,
  userId: string,
  type: 'CAMPUS_CORRECTED' | 'GENDER_CORRECTED',
) {
  return appendAccountChangeEvent(tx, { userId, type, actorType: 'USER', actorUserId: userId });
}
