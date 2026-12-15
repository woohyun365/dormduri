import {
  conflictError,
  forbiddenError,
  notFoundError,
  serviceUnavailableError,
  tooManyRequestsError,
} from '../../platform/http/api-error.js';
import {
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  AUTH_SESSION_IS_CURRENT_CODE,
  AUTH_SESSION_NOT_FOUND_CODE,
  AUTH_SIGNUP_NOT_INVITED_CODE,
} from '@repo/account-contract';

export const authErrors = {
  passwordHashCapacityUnavailable(retryAfterSeconds: number) {
    return serviceUnavailableError(
      AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
      '비밀번호 처리가 잠시 지연되고 있어요.',
      { retryAfterSeconds },
    );
  },

  codeRequestThrottled(retryAfterSeconds: number) {
    return tooManyRequestsError(
      'AUTH_CODE_REQUEST_THROTTLED',
      `너무 잦은 요청이에요. ${retryAfterSeconds}초 후 다시 시도해주세요.`,
      { retryAfterSeconds },
    );
  },

  signupNicknameValidationThrottled(retryAfterSeconds: number) {
    return tooManyRequestsError(
      'AUTH_SIGNUP_NICKNAME_VALIDATION_THROTTLED',
      '닉네임 확인 요청이 잠시 제한됐어요.',
      { retryAfterSeconds },
    );
  },

  signupSubmissionThrottled(retryAfterSeconds: number) {
    return tooManyRequestsError(
      'AUTH_SIGNUP_SUBMISSION_THROTTLED',
      '가입 요청이 잠시 제한됐어요.',
      { retryAfterSeconds },
    );
  },

  signupNotInvited() {
    return forbiddenError(
      AUTH_SIGNUP_NOT_INVITED_CODE,
      '베타 기간이라 초대된 계정만 가입할 수 있어요.',
      { userActionable: false },
    );
  },

  sessionNotFound() {
    return notFoundError(AUTH_SESSION_NOT_FOUND_CODE, '이미 끝났거나 없는 기기 로그인이에요.');
  },

  sessionIsCurrent() {
    return conflictError(
      AUTH_SESSION_IS_CURRENT_CODE,
      '지금 쓰는 기기는 로그아웃으로 끝내 주세요.',
    );
  },

  changePasswordThrottled(retryAfterSeconds: number) {
    return tooManyRequestsError(
      'AUTH_CHANGE_PASSWORD_THROTTLED',
      '비밀번호 변경이 잠시 제한됐어요.',
      { retryAfterSeconds },
    );
  },
};
