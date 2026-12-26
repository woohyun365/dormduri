import type { Prisma } from '@repo/database/client';

/**
 * Uses the birth year correction an operator opened (docs/policies/profile-model.md PM-R51) and tells whether there was
 * one. It shares the transaction of the change, so a change refused later gives the correction back.
 */
export async function consumeBirthYearCorrectionTx(
  tx: Pick<Prisma.TransactionClient, 'userAcademicIdentityChangeAllowance'>,
  userId: string,
): Promise<boolean> {
  const { count } = await tx.userAcademicIdentityChangeAllowance.updateMany({
    where: { userId, birthYearCorrectionRemaining: 1 },
    data: { birthYearCorrectionRemaining: 0 },
  });
  return count === 1;
}
