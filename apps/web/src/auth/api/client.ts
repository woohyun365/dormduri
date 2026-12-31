import type {
  EmailRequest,
  LoginRequest,
  ResetPasswordRequest,
  SignupNicknameValidationRequest,
  SignupRequest,
  VerificationCodeRequest,
  DevAuthUsersResponse,
  LoginResponse,
  ResetPasswordResponse,
  SignupNicknameValidationResponse,
  SignupResponse,
  VerifyCodeResponse,
} from '@repo/account-contract';
import {
  AUTH_SIGNUP_NOT_INVITED_CODE,
  findEmailVerifyResponseSchema,
  validateKnuEmailFormat,
  validatePasswordStructure,
  browserSessionResolutionSchema,
  type BrowserSessionResolution,
} from '@repo/account-contract';
import {
  AUTH_SESSION_STALE_RETRY_HEADER,
  AUTH_SESSION_STALE_RETRY_MAX_MILLISECONDS,
} from '@/auth/model/session-resolution.constants';

import type {
  AuthCodeRequestResult,
  AuthClientErrorBody,
  EmailCodeCheckResult,
  RequestJsonResult,
  SessionCheckAnswer,
} from './auth-api.types';
import {
  isSafeAuthInfrastructureError,
  mapAuthRequestError,
  mapLoginError,
  resolveRetryAfterSeconds,
  SERVER_ERROR_MESSAGE,
} from './error-mapper';
import { changeLogin } from '../pageMemory';
import { BROWSER_CALL_LIMIT_MS, requestJson } from './request-json';
import { duringLoginChange } from './restricted-refusal';

export const authApi = {
  login: async (
    email: LoginRequest['email'],
    password: LoginRequest['password'],
    rememberMe: LoginRequest['rememberMe'] = false,
  ): Promise<LoginResponse> => {
    const { status, data, retryAfterSeconds } = await requestJson<LoginResponse>(
      '/api/auth/login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          password,
          rememberMe,
        }),
      },
    );

    if (status >= 400 || data.success !== true) {
      const seconds = resolveRetryAfterSeconds(status, data, retryAfterSeconds);
      return {
        ...data,
        success: false,
        error: mapLoginError(status, data, retryAfterSeconds),
        ...(seconds !== undefined && data.retryAfterSeconds === undefined
          ? { retryAfterSeconds: seconds }
          : {}),
      };
    }

    changeLogin();
    return data;
  },

  verifyEmailCode: (
    email: VerificationCodeRequest['email'],
    code: VerificationCodeRequest['code'],
  ): Promise<VerifyCodeResponse> => {
    return verifyCode('/api/auth/verify-email-code', email, code);
  },

  validateSignupNickname: (
    data: SignupNicknameValidationRequest,
    signal?: AbortSignal,
  ): Promise<SignupNicknameValidationResponse> => {
    return requestJson<SignupNicknameValidationResponse>('/api/auth/signup/validate-nickname', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal,
    }).then(({ data: response }) => response);
  },

  signup: async (data: SignupRequest): Promise<SignupResponse> => {
    const passwordErr = validatePasswordStructure(data.password, data.email);
    if (passwordErr) {
      return {
        success: false,
        code: 'AUTH_PASSWORD_POLICY_VIOLATION',
        error: passwordErr,
        userActionable: true,
        fieldErrors: { password: passwordErr },
      };
    }

    const {
      status,
      data: response,
      retryAfterSeconds,
    } = await requestJson<SignupResponse>('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (response.success === true) {
      changeLogin();
      return response;
    }

    // The screen says what happened from the code; the wait may come in the body or only in the header.
    const seconds = resolveRetryAfterSeconds(status, response, retryAfterSeconds);
    return {
      ...response,
      success: false,
      ...(seconds !== undefined && response.retryAfterSeconds === undefined
        ? { retryAfterSeconds: seconds }
        : {}),
    };
  },

  resetPassword: async (
    email: EmailRequest['email'],
    newPassword: ResetPasswordRequest['newPassword'],
  ): Promise<ResetPasswordResponse> => {
    const passwordErr = validatePasswordStructure(newPassword, email);
    if (passwordErr) {
      return { success: false, error: passwordErr };
    }

    const { status, data, retryAfterSeconds } = await requestJson<ResetPasswordResponse>(
      '/api/auth/reset-password',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ newPassword }),
      },
    );

    if (status >= 400 || data.success !== true) {
      const seconds = resolveRetryAfterSeconds(status, data, retryAfterSeconds);
      return {
        ...data,
        success: false,
        error: isSafeAuthInfrastructureError(status, data)
          ? SERVER_ERROR_MESSAGE
          : mapAuthRequestError(status, data, retryAfterSeconds),
        ...(seconds !== undefined && data.retryAfterSeconds === undefined
          ? { retryAfterSeconds: seconds }
          : {}),
      };
    }

    return data;
  },

  verifyResetCode: (
    email: VerificationCodeRequest['email'],
    code: VerificationCodeRequest['code'],
  ): Promise<VerifyCodeResponse> => {
    return verifyCode('/api/auth/verify-reset-code', email, code);
  },

  resolveSession: async (signal?: AbortSignal): Promise<SessionCheckAnswer> => {
    const firstResolution = await requestBrowserSessionResolution(signal);
    const retryAfterMilliseconds = parseSessionRetryMilliseconds(
      firstResolution.headers.get(AUTH_SESSION_STALE_RETRY_HEADER),
    );

    if (retryAfterMilliseconds !== null) {
      await waitForSessionRetry(retryAfterMilliseconds, signal);
      const retriedResolution = await requestBrowserSessionResolution(signal);
      return parseBrowserSessionResolution(retriedResolution);
    }

    return parseBrowserSessionResolution(firstResolution);
  },

  getDevUsers: async (): Promise<DevAuthUsersResponse> => {
    const { status, data } = await requestJson<DevAuthUsersResponse>('/api/auth/dev-users', {
      method: 'GET',
      cache: 'no-store',
    });

    if (status >= 400 || data.success !== true) {
      return {
        success: false,
        error: data.error ?? '개발용 유저 목록을 불러오지 못했습니다.',
      };
    }

    return data;
  },

  // False for an HTTP failure or a body that is not the BFF's success: the session may still be open, so the
  // caller must not tell the member they are logged out.
  logout: async (): Promise<{ success: boolean }> => {
    const { status, data } = await duringLoginChange(() =>
      requestJson<{ success?: boolean }>('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
    );
    return { success: status < 400 && data.success === true };
  },

  sendSignupCode: async (email: EmailRequest['email']): Promise<AuthCodeRequestResult> => {
    const formatError = validateKnuEmailFormat(email);
    if (formatError) {
      return { success: false, error: formatError };
    }

    return sendCode('/api/auth/send-signup-code', email);
  },

  sendResetCode: async (email: EmailRequest['email']): Promise<AuthCodeRequestResult> => {
    const formatError = validateKnuEmailFormat(email);
    if (formatError) {
      return { success: false, error: formatError };
    }

    return sendCode('/api/auth/send-reset-code', email);
  },

  // The email finding's two calls (AU-R160). The service answers a code request the same whether or not the address is a
  // member's recovery address, and a wrong code the same as an address that is none; only a right code answers the login
  // address.
  sendFindEmailCode: (email: EmailRequest['email']): Promise<AuthCodeRequestResult> =>
    sendCode('/api/auth/find-email/code', email),

  verifyFindEmailCode: async (
    email: VerificationCodeRequest['email'],
    code: VerificationCodeRequest['code'],
  ): Promise<EmailCodeCheckResult<string>> => {
    const checked = await verifyCode('/api/auth/find-email/verify', email, code);
    if (!checked.success) return checked;
    const parsed = findEmailVerifyResponseSchema.safeParse(checked);
    return parsed.success && parsed.data.success
      ? { success: true, answer: parsed.data.loginEmail }
      : { success: false, code: 'BFF_RESPONSE_INVALID' };
  },
};

function requestBrowserSessionResolution(signal?: AbortSignal) {
  return requestJson<BrowserSessionResolution>('/api/auth/session/resolve', {
    method: 'POST',
    cache: 'no-store',
    signal,
    limitMs: BROWSER_CALL_LIMIT_MS,
  });
}

function parseBrowserSessionResolution({
  status,
  data,
  retryAfterSeconds: seconds,
}: RequestJsonResult<BrowserSessionResolution>): SessionCheckAnswer {
  const parsed = browserSessionResolutionSchema.safeParse(data);
  if (parsed.success && parsed.data.status !== 'unavailable') return parsed.data;
  // The check's own answer names a time only when the service refused it as one too many; a server before the BFF names one
  // while it is closed.
  const limited = status === 429 || (parsed.success && seconds !== undefined);
  return {
    status: 'unavailable',
    code: 'AUTH_SESSION_UNAVAILABLE',
    ...(limited || seconds !== undefined
      ? {
          asked: { ...(seconds === undefined ? {} : { seconds }), ...(limited ? { limited } : {}) },
        }
      : {}),
  };
}

function parseSessionRetryMilliseconds(value: string | null): number | null {
  if (!value) {
    return null;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }

  return Math.min(parsed, AUTH_SESSION_STALE_RETRY_MAX_MILLISECONDS);
}

function waitForSessionRetry(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('aborted', 'AbortError'));
  }

  return new Promise((resolve, reject) => {
    const handleAbort = () => {
      clearTimeout(timeoutId);
      reject(new DOMException('aborted', 'AbortError'));
    };
    const timeoutId = setTimeout(() => {
      signal?.removeEventListener('abort', handleAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener('abort', handleAbort, { once: true });
  });
}

async function sendCode(
  path: '/api/auth/send-signup-code' | '/api/auth/send-reset-code' | '/api/auth/find-email/code',
  email: EmailRequest['email'],
): Promise<AuthCodeRequestResult> {
  const { status, data, retryAfterSeconds } = await requestJson<AuthClientErrorBody>(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email }),
  });

  if (status >= 400 || data.success !== true) {
    const seconds = resolveRetryAfterSeconds(status, data, retryAfterSeconds);
    return {
      success: false,
      error: mapAuthRequestError(status, data, retryAfterSeconds),
      ...(seconds !== undefined ? { retryAfterSeconds: seconds } : {}),
      ...(data.code === AUTH_SIGNUP_NOT_INVITED_CODE ? { notInvited: true as const } : {}),
    };
  }

  return { success: true };
}

async function verifyCode(
  path:
    '/api/auth/verify-email-code' | '/api/auth/verify-reset-code' | '/api/auth/find-email/verify',
  email: VerificationCodeRequest['email'],
  code: VerificationCodeRequest['code'],
): Promise<VerifyCodeResponse> {
  const { status, data, retryAfterSeconds } = await requestJson<VerifyCodeResponse>(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, code }),
  });

  if (status >= 400) {
    const seconds = resolveRetryAfterSeconds(status, data, retryAfterSeconds);
    return {
      ...data,
      success: false,
      error: mapAuthRequestError(status, data, retryAfterSeconds),
      ...(seconds !== undefined && data.retryAfterSeconds === undefined
        ? { retryAfterSeconds: seconds }
        : {}),
    };
  }

  return data;
}
