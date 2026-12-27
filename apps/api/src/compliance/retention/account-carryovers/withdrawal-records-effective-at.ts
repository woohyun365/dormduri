/**
 * The privacy policy revision that announces what a withdrawal leaves for a later sign-up and the counts of withdrawal
 * reasons applies from this time (docs/policies/data-retention.md DR-R27, DR-R28). A withdrawal before it leaves neither,
 * whenever it is handled.
 */
export const WITHDRAWAL_RECORDS_EFFECTIVE_AT = new Date('2027-01-05T00:00:00+09:00');

export function leavesWithdrawalRecords(withdrawnAt: Date): boolean {
  return withdrawnAt.getTime() >= WITHDRAWAL_RECORDS_EFFECTIVE_AT.getTime();
}
