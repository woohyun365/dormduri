import type { AcademicIdentityEditUnavailableReason } from '@repo/account-contract';
import { hasSeasonRegistration, type SeasonRegistrationClient } from '@repo/account-data-access';
import type { Prisma } from '@repo/database/client';
import type { Campus } from '@repo/database/enums';
import {
  findCurrentOrUpcomingAcademicYear,
  isCollegeChangeUsed,
} from './academic-college-change-allowance.repository.js';

export type AcademicIdentityEditClient = SeasonRegistrationClient &
  Pick<Prisma.TransactionClient, 'season' | 'userAcademicIdentityChangeAllowance'>;

export interface AcademicIdentityEditState {
  /** False only when neither the college nor the birth year can change. */
  canEdit: boolean;
  unavailableReasons: AcademicIdentityEditUnavailableReason[];
}

/**
 * Why the member cannot change the college or the birth year now, by the rules `update-academic-identity.command.ts`
 * saves with. It reads only: a chance is used, and a new year's row is made, when the member saves.
 */
export async function readAcademicIdentityEditState(
  client: AcademicIdentityEditClient,
  input: { userId: string; campus: Campus; lockedBySeason: boolean; now: Date },
): Promise<AcademicIdentityEditState> {
  // The season lock holds both, whatever chances are left.
  if (input.lockedBySeason) {
    return { canEdit: false, unavailableReasons: ['CURRENT_SEASON_REGISTRATION_LOCK'] };
  }

  const [allowance, academicYear] = await Promise.all([
    client.userAcademicIdentityChangeAllowance.findUnique({
      where: { userId: input.userId },
      select: {
        academicYear: true,
        collegeChangeRemaining: true,
        birthYearCorrectionRemaining: true,
      },
    }),
    findCurrentOrUpcomingAcademicYear(client, input),
  ]);

  const unavailableReasons: AcademicIdentityEditUnavailableReason[] = [];
  const birthYearLocked =
    allowance?.birthYearCorrectionRemaining !== 1 &&
    (await hasSeasonRegistration(client, input.userId));
  if (birthYearLocked) unavailableReasons.push('BIRTH_YEAR_LOCKED_AFTER_REGISTRATION');

  const collegeBlock = collegeChangeBlock(allowance, academicYear);
  if (collegeBlock) unavailableReasons.push(collegeBlock);

  return { canEdit: !(birthYearLocked && collegeBlock), unavailableReasons };
}

function collegeChangeBlock(
  allowance: Parameters<typeof isCollegeChangeUsed>[0],
  academicYear: number | null,
): AcademicIdentityEditUnavailableReason | null {
  if (academicYear === null) return 'ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE';
  return isCollegeChangeUsed(allowance, academicYear) ? 'COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED' : null;
}
