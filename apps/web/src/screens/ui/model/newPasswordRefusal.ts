import { newPasswordRefusalCopy } from './formCopy';

/** What a request with a new password is refused with, as far as the field of that password goes. */
interface Refusal {
  readonly code?: string;
  readonly fieldErrors?: Readonly<Record<string, string>>;
}

/**
 * The words at the new password's field, or undefined when the refusal is not about it. The code picks them. The
 * service's own sentence is never shown: a refusal that names the field under another code reads like the policy's.
 */
export function newPasswordRefusal(refusal: Refusal, field: string): string | undefined {
  if (refusal.code === 'AUTH_PASSWORD_UNCHANGED') return newPasswordRefusalCopy.unchanged;
  return refusal.code === 'AUTH_PASSWORD_POLICY_VIOLATION' || refusal.fieldErrors?.[field]
    ? newPasswordRefusalCopy.policy
    : undefined;
}
