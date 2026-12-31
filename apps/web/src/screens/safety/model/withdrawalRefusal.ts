/** Why a request to withdraw was not sent; `limited` until a time, whether of inquiries or of tries at the password. */
export type WithdrawalFailure =
  | { readonly kind: 'wrongPassword' }
  | { readonly kind: 'limited'; readonly retryAt: string }
  | { readonly kind: 'notRestricted' }
  | { readonly kind: 'failed' };

type Refusal = {
  readonly status: number;
  readonly code?: string;
  readonly retryAt?: string;
  readonly retryAfterSeconds?: number;
};

export function mapWithdrawalRefusal(refusal: Refusal, now: Date): WithdrawalFailure {
  switch (refusal.code) {
    case 'ACCOUNT_DELETION_PASSWORD_MISMATCH':
      return { kind: 'wrongPassword' };
    case 'ACCOUNT_WITHDRAWAL_NOT_RESTRICTED':
      return { kind: 'notRestricted' };
  }
  if (refusal.status !== 429) return { kind: 'failed' };
  if (refusal.retryAt !== undefined && !Number.isNaN(Date.parse(refusal.retryAt))) {
    return { kind: 'limited', retryAt: refusal.retryAt };
  }
  // A limit that names no time is a failed try, not a screen without a time.
  if (refusal.retryAfterSeconds === undefined) return { kind: 'failed' };
  const retryAt = new Date(now.getTime() + refusal.retryAfterSeconds * 1000);
  return { kind: 'limited', retryAt: retryAt.toISOString() };
}
