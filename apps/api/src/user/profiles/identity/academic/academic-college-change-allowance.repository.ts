import type { Prisma } from '@repo/database/client';
import type { Campus } from '@repo/database/enums';
import { PrismaService } from '#platform/database/prisma.service.js';
import { formatKstDate } from '#platform/time/kst-date.js';
import { currentUserErrors } from '../../errors/current-user.errors.js';

type AcademicIdentityAllowanceClient =
  | Pick<PrismaService, 'season' | 'userAcademicIdentityChangeAllowance'>
  | Pick<Prisma.TransactionClient, 'season' | 'userAcademicIdentityChangeAllowance'>;

export interface ConsumeAcademicCollegeAllowanceInput {
  userId: string;
  campus: Campus;
  now: Date;
}

type AllowanceResetReason = 'INITIAL_CYCLE_ALLOWANCE' | 'ACADEMIC_CYCLE_ROLLOVER';

export async function consumeAcademicCollegeChangeAllowanceTx(
  client: AcademicIdentityAllowanceClient,
  input: ConsumeAcademicCollegeAllowanceInput,
) {
  const academicYear = await findCurrentOrUpcomingAcademicYear(client, input);
  if (academicYear === null) {
    throw currentUserErrors.academicCorrectionCycleUnavailable();
  }
  const allowance = await client.userAcademicIdentityChangeAllowance.findUnique({
    where: { userId: input.userId },
    select: {
      academicYear: true,
      collegeChangeRemaining: true,
    },
  });

  if (!allowance || allowance.academicYear !== academicYear) {
    await rolloverAcademicCollegeAllowance(client, {
      userId: input.userId,
      academicYear,
      resetReason: allowance ? 'ACADEMIC_CYCLE_ROLLOVER' : 'INITIAL_CYCLE_ALLOWANCE',
    });
  } else if (isCollegeChangeUsed(allowance, academicYear)) {
    throw currentUserErrors.academicCollegeChangeAllowanceExhausted();
  }

  const updateResult = await client.userAcademicIdentityChangeAllowance.updateMany({
    where: {
      userId: input.userId,
      academicYear,
      collegeChangeRemaining: { gt: 0 },
    },
    data: {
      collegeChangeRemaining: { decrement: 1 },
    },
  });

  if (updateResult.count !== 1) {
    throw currentUserErrors.academicCollegeChangeAllowanceExhausted();
  }
}

/** Whether the college change of `academicYear` is gone. No row, or one of another year, still has its change. */
export function isCollegeChangeUsed(
  allowance: { academicYear: number; collegeChangeRemaining: number } | null,
  academicYear: number,
): boolean {
  return allowance?.academicYear === academicYear && allowance.collegeChangeRemaining <= 0;
}

async function rolloverAcademicCollegeAllowance(
  client: AcademicIdentityAllowanceClient,
  input: {
    userId: string;
    academicYear: number;
    resetReason: AllowanceResetReason;
  },
) {
  await client.userAcademicIdentityChangeAllowance.upsert({
    where: { userId: input.userId },
    create: {
      userId: input.userId,
      academicYear: input.academicYear,
      collegeChangeRemaining: 1,
      resetReason: input.resetReason,
    },
    update: {
      academicYear: input.academicYear,
      collegeChangeRemaining: 1,
      resetReason: input.resetReason,
    },
  });
}

/** The year whose college change counts now: the campus's current season, else its next one, else none. */
export async function findCurrentOrUpcomingAcademicYear(
  client: Pick<AcademicIdentityAllowanceClient, 'season'>,
  input: Pick<ConsumeAcademicCollegeAllowanceInput, 'campus' | 'now'>,
): Promise<number | null> {
  const today = new Date(`${formatKstDate(input.now)}T00:00:00.000Z`);
  const currentSeason = await client.season.findFirst({
    where: {
      campusCode: input.campus,
      preparationStartDate: { lte: today },
      seasonEndDate: { gte: today },
    },
    orderBy: [{ seasonEndDate: 'asc' }, { matchingStartDate: 'asc' }, { createdAt: 'asc' }],
    select: {
      academicYear: true,
    },
  });

  if (currentSeason) {
    return currentSeason.academicYear;
  }

  const upcomingSeason = await client.season.findFirst({
    where: {
      campusCode: input.campus,
      preparationStartDate: { gt: today },
    },
    orderBy: [{ preparationStartDate: 'asc' }, { matchingStartDate: 'asc' }, { createdAt: 'asc' }],
    select: {
      academicYear: true,
    },
  });

  return upcomingSeason?.academicYear ?? null;
}
