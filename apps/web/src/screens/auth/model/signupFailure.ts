import {
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  AUTH_SIGNUP_NOT_INVITED_CODE,
  type SignupNicknameValidationResponse,
  type SignupResponse,
} from '@repo/account-contract';
import { signupAcademicCopy, signupCredentialsCopy, signupEmailCopy } from './signupCopy';
import type { SignupStepId } from './signupSteps';
import { newPasswordRefusalCopy } from '../../ui/model/formCopy';
import { waitFailure, type SubmitFailure } from '../../ui/model/submitResult';

export type SignupRecoveryField =
  'email' | 'nickname' | 'password' | 'campus' | 'gender' | 'collegeCode' | 'birthYear';

export type SignupFieldErrors = Partial<Record<SignupRecoveryField, string>>;

/**
 * Where a failed submit leaves the member: on the last step with what was typed (`network`, `server`), the same with a
 * wait before the next try (`capacity`, `throttled`), back at the step whose field was refused (`field_error`), or at
 * the first step because the email has to be verified again (`verification_expired`), already has an account
 * (`already_registered`) or is not on the beta allowlist any more (`not_invited`, AU-R158).
 */
export type SignupFailure =
  | SubmitFailure
  | { readonly kind: 'verification_expired' }
  | { readonly kind: 'already_registered' }
  | { readonly kind: 'not_invited' }
  | {
      readonly kind: 'field_error';
      readonly targetStepId: SignupStepId;
      readonly fieldErrors: SignupFieldErrors;
    };

// What each field says when the service refused its value. The service's own sentence is never shown.
const REFUSED_FIELD: Readonly<Record<SignupRecoveryField, string>> = {
  email: signupEmailCopy.notSchoolEmail,
  nickname: signupCredentialsCopy.nicknameRefused,
  password: newPasswordRefusalCopy.policy,
  campus: signupAcademicCopy.campusRequired,
  gender: signupAcademicCopy.genderRequired,
  collegeCode: signupAcademicCopy.collegeRequired,
  birthYear: signupAcademicCopy.birthYearRequired,
};

function refusedFields(fieldErrors: Record<string, string> | undefined): SignupFieldErrors {
  return Object.fromEntries(
    Object.entries(REFUSED_FIELD).filter(([field]) => fieldErrors?.[field]),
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

/** The words at the nickname's field when its check refused it, or undefined when the check itself failed. */
export function nicknameRefusal(
  result: Extract<SignupNicknameValidationResponse, { success: false }>,
): string | undefined {
  switch (result.code) {
    case 'AUTH_NICKNAME_ALREADY_TAKEN':
      return signupCredentialsCopy.nicknameTaken;
    case 'AUTH_SIGNUP_NICKNAME_NOT_ALLOWED':
      return signupCredentialsCopy.nicknameNotAllowed;
    case 'AUTH_SIGNUP_NICKNAME_INVALID':
      return signupCredentialsCopy.nicknameRefused;
    default:
      return result.fieldErrors?.nickname ? signupCredentialsCopy.nicknameRefused : undefined;
  }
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
    case AUTH_SIGNUP_NOT_INVITED_CODE:
      return { kind: 'not_invited' };
    case 'AUTH_NICKNAME_ALREADY_TAKEN':
      return fieldFailure({ nickname: signupCredentialsCopy.nicknameTaken });
    case 'AUTH_SIGNUP_COLLEGE_UNAVAILABLE':
      return fieldFailure({ collegeCode: signupAcademicCopy.collegeUnavailable });
    case 'AUTH_PASSWORD_POLICY_VIOLATION':
      return fieldFailure({ password: newPasswordRefusalCopy.policy });
    case 'AUTH_INVALID_EMAIL_FORMAT':
    case 'AUTH_SIGNUP_VALIDATION_FAILED': {
      const fieldErrors = refusedFields(result.fieldErrors);
      return Object.keys(fieldErrors).length > 0 ? fieldFailure(fieldErrors) : { kind: 'server' };
    }
    case AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE:
      return waitFailure('capacity', result.retryAfterSeconds);
    default:
      // Any other refusal with a time is a limit, the service's own or one in front of it; without a time it is the
      // plain server failure.
      return waitFailure('throttled', result.retryAfterSeconds);
  }
}
