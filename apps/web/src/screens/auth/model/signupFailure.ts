import {
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  type SignupResponse,
} from '@repo/account-contract';
import { signupAcademicCopy, signupCredentialsCopy } from './signupCopy';
import type { SignupStepId } from './signupSteps';

export type SignupRecoveryField =
  'email' | 'nickname' | 'password' | 'campus' | 'gender' | 'collegeCode' | 'birthYear';

export type SignupFieldErrors = Partial<Record<SignupRecoveryField, string>>;

/**
 * Where a failed submit leaves the member: on the last step with what was typed (`network`, `server`), the same with a
 * wait before the next try (`capacity`, `throttled`), back at the step whose field was refused (`field_error`), or at
 * the first step because the email has to be verified again (`verification_expired`) or already has an account
 * (`already_registered`).
 */
export type SignupFailure =
  | { readonly kind: 'network' }
  | { readonly kind: 'server' }
  | { readonly kind: 'capacity' | 'throttled'; readonly retryAfterSeconds: number }
  | { readonly kind: 'verification_expired' }
  | { readonly kind: 'already_registered' }
  | {
      readonly kind: 'field_error';
      readonly targetStepId: SignupStepId;
      readonly fieldErrors: SignupFieldErrors;
    };

const RECOVERY_FIELDS = new Set<string>([
  'email',
  'nickname',
  'password',
  'campus',
  'gender',
  'collegeCode',
  'birthYear',
] satisfies SignupRecoveryField[]);

function recoverableFieldErrors(
  fieldErrors: Record<string, string> | undefined,
): SignupFieldErrors {
  return Object.fromEntries(
    Object.entries(fieldErrors ?? {}).filter(([field]) => RECOVERY_FIELDS.has(field)),
  );
}

function stepOfField(fieldErrors: SignupFieldErrors): SignupStepId {
  if (fieldErrors.email) return 'EMAIL_VERIFICATION';
  if (fieldErrors.nickname || fieldErrors.password) return 'ACCOUNT_CREDENTIALS';
  return 'ACADEMIC_IDENTITY';
}

function fieldFailure(fieldErrors: SignupFieldErrors): SignupFailure {
  return { kind: 'field_error', targetStepId: stepOfField(fieldErrors), fieldErrors };
}

/** The wait a capacity or submission-limit answer asks for; without one the failure is the plain server one. */
function waitFailure(
  kind: 'capacity' | 'throttled',
  retryAfterSeconds: number | undefined,
): SignupFailure {
  return retryAfterSeconds !== undefined && retryAfterSeconds > 0
    ? { kind, retryAfterSeconds: Math.ceil(retryAfterSeconds) }
    : { kind: 'server' };
}

/**
 * A refused signup as the place to go on from. The consent documents changing (`AUTH_LEGAL_ACCEPTANCE_STALE`) is the
 * controller's own case: it reads the documents again.
 */
export function mapSignupFailure(
  result: Extract<SignupResponse, { success: false }>,
): SignupFailure {
  switch (result.code) {
    case 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED':
      return { kind: 'verification_expired' };
    case 'AUTH_EMAIL_ALREADY_REGISTERED':
      return { kind: 'already_registered' };
    case 'AUTH_NICKNAME_ALREADY_TAKEN':
      return fieldFailure({
        nickname: result.fieldErrors?.nickname ?? signupCredentialsCopy.nicknameTaken,
      });
    case 'AUTH_SIGNUP_COLLEGE_UNAVAILABLE':
      return fieldFailure({
        collegeCode: result.fieldErrors?.collegeCode ?? signupAcademicCopy.collegeUnavailable,
      });
    case 'AUTH_PASSWORD_POLICY_VIOLATION': {
      const password = result.fieldErrors?.password ?? result.error;
      return password ? fieldFailure({ password }) : { kind: 'server' };
    }
    case 'AUTH_INVALID_EMAIL_FORMAT':
    case 'AUTH_SIGNUP_VALIDATION_FAILED': {
      const fieldErrors = recoverableFieldErrors(result.fieldErrors);
      return Object.keys(fieldErrors).length > 0 ? fieldFailure(fieldErrors) : { kind: 'server' };
    }
    case AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE:
      return waitFailure('capacity', result.retryAfterSeconds);
    case 'AUTH_SIGNUP_SUBMISSION_THROTTLED':
      return waitFailure('throttled', result.retryAfterSeconds);
    default:
      return { kind: 'server' };
  }
}
