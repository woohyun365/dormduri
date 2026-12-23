import {
  AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED_CODE,
  AUTH_RECOVERY_EMAIL_IN_USE_CODE,
  AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS_CODE,
  recoveryEmailCodeRequestSchema,
  validateKnuEmailFormat,
} from '@repo/account-contract';
import { recoveryEmailCopy } from './settingsCopy';

/** What is wrong with a typed recovery address before a code is asked for ('' when nothing is). */
export function recoveryEmailAddressError(address: string): string {
  if (!recoveryEmailCodeRequestSchema.safeParse({ email: address }).success) {
    return recoveryEmailCopy.errors.format;
  }
  return validateKnuEmailFormat(address) === '' ? recoveryEmailCopy.errors.school : '';
}

/** What a refusal says at the address field; undefined when it is not of the address. */
export function recoveryEmailAddressRefusal(code: string | undefined): string | undefined {
  switch (code) {
    case AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS_CODE:
      return recoveryEmailCopy.errors.school;
    case AUTH_RECOVERY_EMAIL_IN_USE_CODE:
      return recoveryEmailCopy.errors.inUse;
    default:
      return undefined;
  }
}

/** The service asks for the consent of a first address: the one being changed was deleted meanwhile. */
export function asksRecoveryEmailConsent(code: string | undefined): boolean {
  return code === AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED_CODE;
}
