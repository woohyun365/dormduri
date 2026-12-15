import {
  changePasswordResponseSchema,
  changePasswordWithEmailCodeResponseSchema,
  loginResponseSchema,
  signupResponseSchema,
  verifyChangePasswordCodeTransportResponseSchema,
  verifyResetCodeTransportResponseSchema,
  verifySignupCodeTransportResponseSchema,
} from '@repo/account-contract';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildJsonResponse, forwardAuthRequest } from '@/app/api/_bff/auth';
import type { AuthUpstreamResponseSchema } from '@/app/api/_bff/auth/auth-forward';

// The API error filter (apps/api/src/platform/http/api-exception.filter.ts) adds statusCode, timestamp and path to every
// refusal body. A request limit (429) with a code passes with its safe error fields and wait whether or not the answer's
// contract lists its code; any other refusal is checked against the contract without those three envelope fields.

function stubRefusal(
  status: number,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...headers },
      });
    }),
  );
}

function envelope(status: number, path: string) {
  return { statusCode: status, timestamp: '2026-12-15T08:00:00.000Z', path };
}

const schema = (value: unknown) => value as AuthUpstreamResponseSchema;

describe('auth BFF refusals with the API error envelope', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['/auth/change-password', changePasswordResponseSchema, 'AUTH_CHANGE_PASSWORD_THROTTLED'],
    [
      '/auth/change-password/email-code',
      changePasswordWithEmailCodeResponseSchema,
      'AUTH_CHANGE_PASSWORD_THROTTLED',
    ],
    ['/auth/login', loginResponseSchema, 'TOO_MANY_REQUESTS'],
    ['/auth/signup', signupResponseSchema, 'AUTH_SIGNUP_SUBMISSION_THROTTLED'],
    ['/auth/verify-email-code', verifySignupCodeTransportResponseSchema, 'TOO_MANY_REQUESTS'],
    ['/auth/verify-reset-code', verifyResetCodeTransportResponseSchema, 'TOO_MANY_REQUESTS'],
    [
      '/auth/verify-change-password-code',
      verifyChangePasswordCodeTransportResponseSchema,
      'TOO_MANY_REQUESTS',
    ],
  ])(
    'passes the 429 of %s with its code and wait, without the envelope',
    async (path, responseSchema, code) => {
      stubRefusal(
        429,
        {
          success: false,
          error: '잠시 후 다시 시도해주세요.',
          code,
          ...envelope(429, path),
          retryAfterSeconds: 42,
        },
        { 'Retry-After': '42' },
      );

      const result = await forwardAuthRequest('POST', path, {}, undefined, {
        responseSchema: schema(responseSchema),
      });
      const response = buildJsonResponse(result.response, result.json);

      expect(result.failureKind).toBeUndefined();
      expect(response.status).toBe(429);
      expect(response.headers.get('Retry-After')).toBe('42');
      await expect(response.json()).resolves.toEqual({
        success: false,
        error: '잠시 후 다시 시도해주세요.',
        code,
        retryAfterSeconds: 42,
      });
    },
  );

  it('passes the IP limit 429 the answer does not list, with only the safe error fields and its wait', async () => {
    stubRefusal(
      429,
      {
        success: false,
        error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
        code: 'TOO_MANY_REQUESTS',
        ...envelope(429, '/auth/change-password'),
        accessToken: 'v1.leaked-access-token',
        retryAfterSeconds: 30,
      },
      { 'Retry-After': '30' },
    );

    const result = await forwardAuthRequest('POST', '/auth/change-password', {}, undefined, {
      responseSchema: schema(changePasswordResponseSchema),
    });

    expect(result.failureKind).toBeUndefined();
    expect(result.response.status).toBe(429);
    expect(result.response.headers.get('Retry-After')).toBe('30');
    expect(result.json).toEqual({
      success: false,
      error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
      code: 'TOO_MANY_REQUESTS',
      retryAfterSeconds: 30,
    });
  });

  it('answers 502 for a passed refusal whose fields break the common error shape', async () => {
    stubRefusal(
      429,
      {
        success: false,
        error: '요청이 너무 많습니다.',
        code: 'TOO_MANY_REQUESTS',
        ...envelope(429, '/auth/change-password'),
        retryAfterSeconds: 'soon',
      },
      { 'Retry-After': '30' },
    );

    const result = await forwardAuthRequest('POST', '/auth/change-password', {}, undefined, {
      responseSchema: schema(changePasswordResponseSchema),
    });

    expect(result.failureKind).toBe('invalid-response');
    expect(result.response.status).toBe(502);
  });

  it('still answers 502 for a 429 without a code where the answer needs one', async () => {
    stubRefusal(429, { success: false, error: '요청이 너무 많습니다.' }, { 'Retry-After': '30' });

    const result = await forwardAuthRequest('POST', '/auth/change-password', {}, undefined, {
      responseSchema: schema(changePasswordResponseSchema),
    });

    expect(result.failureKind).toBe('invalid-response');
    expect(result.response.status).toBe(502);
  });

  it('passes another refusal whose code the answer knows, without the envelope', async () => {
    stubRefusal(400, {
      success: false,
      error: '인증 코드가 올바르지 않습니다.',
      code: 'AUTH_VERIFICATION_CODE_INVALID',
      userActionable: true,
      fieldErrors: { code: '인증 코드가 올바르지 않습니다.' },
      ...envelope(400, '/auth/verify-email-code'),
    });

    const result = await forwardAuthRequest('POST', '/auth/verify-email-code', {}, undefined, {
      responseSchema: schema(verifySignupCodeTransportResponseSchema),
    });

    expect(result.failureKind).toBeUndefined();
    expect(result.response.status).toBe(400);
    expect(result.json).toEqual({
      success: false,
      error: '인증 코드가 올바르지 않습니다.',
      code: 'AUTH_VERIFICATION_CODE_INVALID',
      userActionable: true,
      fieldErrors: { code: '인증 코드가 올바르지 않습니다.' },
    });
  });

  it('still answers 502 for a 401 without a code where the answer needs one, as for one without the envelope', async () => {
    stubRefusal(401, {
      success: false,
      error: '로그인이 필요합니다.',
      ...envelope(401, '/auth/change-password'),
    });

    const result = await forwardAuthRequest('POST', '/auth/change-password', {}, undefined, {
      responseSchema: schema(changePasswordResponseSchema),
    });

    expect(result.failureKind).toBe('invalid-response');
    expect(result.response.status).toBe(502);
  });

  it('passes a 401 without a code where the answer allows one, without the envelope', async () => {
    stubRefusal(401, {
      success: false,
      error: '로그인이 필요합니다.',
      ...envelope(401, '/auth/verify-email-code'),
    });

    const result = await forwardAuthRequest('POST', '/auth/verify-email-code', {}, undefined, {
      responseSchema: schema(verifySignupCodeTransportResponseSchema),
    });

    expect(result.failureKind).toBeUndefined();
    expect(result.response.status).toBe(401);
    expect(result.json).toEqual({ success: false, error: '로그인이 필요합니다.' });
  });

  it('still answers 502 for a refusal whose own fields break the contract', async () => {
    stubRefusal(400, {
      success: false,
      code: 'SOMETHING_ELSE',
      error: '알 수 없음',
      ...envelope(400, '/auth/change-password'),
    });

    const result = await forwardAuthRequest('POST', '/auth/change-password', {}, undefined, {
      responseSchema: schema(changePasswordResponseSchema),
    });

    expect(result.failureKind).toBe('invalid-response');
    expect(result.response.status).toBe(502);
  });

  it('still answers 502 for a success that carries the envelope fields', async () => {
    stubRefusal(200, { success: true, ...envelope(200, '/auth/verify-email-code') });

    const result = await forwardAuthRequest('POST', '/auth/verify-email-code', {}, undefined, {
      responseSchema: schema(verifySignupCodeTransportResponseSchema),
    });

    expect(result.failureKind).toBe('invalid-response');
    expect(result.response.status).toBe(502);
  });
});
