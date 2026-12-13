import {
  accountDeletionRequestAcceptedSchema,
  authSessionListResponseSchema,
  type AccountDeletionRequestAccepted,
  type AuthSessionDevice,
} from '@repo/account-contract';
import { invalidAnswer, refusalOf, type AccountResult } from './account-result';
import { requestJson } from './request-json';

type Body = Record<string, unknown> & { retryAfterSeconds?: number };

// The account screens' calls through the BFF (/api/auth/*): the device list and ending another device, the password
// change, leaving the service. Each answers the data or the refusal's status and code; the screen's model says what a
// refusal means there (a session that ended, the reconsent gate, a field to fix).
export const accountApi = {
  listSessions: async (signal?: AbortSignal): Promise<AccountResult<AuthSessionDevice[]>> => {
    const { status, data, retryAfterSeconds } = await requestJson<Body>('/api/auth/sessions', {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
    if (status >= 400) return refusalOf(status, data, retryAfterSeconds);
    const parsed = authSessionListResponseSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data.sessions } : invalidAnswer;
  },

  revokeSession: async (sessionId: string): Promise<AccountResult<null>> => {
    const { status, data, retryAfterSeconds } = await requestJson<Body>(
      `/api/auth/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' },
    );
    return status >= 400 ? refusalOf(status, data, retryAfterSeconds) : { ok: true, data: null };
  },

  changePassword: async (
    currentPassword: string,
    newPassword: string,
  ): Promise<AccountResult<null>> => {
    const { status, data, retryAfterSeconds } = await requestJson<Body>(
      '/api/auth/change-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      },
    );
    if (status >= 400 || data.success !== true) return refusalOf(status, data, retryAfterSeconds);
    return { ok: true, data: null };
  },

  deleteAccount: async (
    password: string,
  ): Promise<AccountResult<AccountDeletionRequestAccepted>> => {
    const { status, data, retryAfterSeconds } = await requestJson<Body>(
      '/api/auth/delete-account',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      },
    );
    if (status >= 400) return refusalOf(status, data, retryAfterSeconds);
    const parsed = accountDeletionRequestAcceptedSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : invalidAnswer;
  },
};
