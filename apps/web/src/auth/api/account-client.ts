import {
  accountDeletionRequestAcceptedSchema,
  authSessionListResponseSchema,
  authSessionRevokeOthersResponseSchema,
  type AccountDeletionRequestAccepted,
  type AuthSessionDevice,
} from '@repo/account-contract';
import {
  acceptedUnreadableAnswer,
  invalidAnswer,
  refusalOf,
  type AccountResult,
} from './account-result';
import { requestJson } from './request-json';
import { withSessionRenewal } from './session-renewal';

type Body = Record<string, unknown> & { retryAfterSeconds?: number };

// The account screens' calls through the BFF (/api/auth/*): the device list, ending another device or every other
// device, the password change with the current password or with a code mailed to the account's address, leaving the
// service. Each answers the data or the refusal's status and code; the
// screen's model says what a refusal means there (a session that ended, the reconsent gate, a field to fix). A 401 is
// asked of the session check once first, as the access cookie may only have expired (./session-renewal.ts).
export const accountApi = {
  listSessions: (signal?: AbortSignal): Promise<AccountResult<AuthSessionDevice[]>> =>
    withSessionRenewal(async () => {
      const { status, data, retryAfterSeconds } = await requestJson<Body>('/api/auth/sessions', {
        method: 'GET',
        cache: 'no-store',
        signal,
      });
      if (status >= 400) return refusalOf(status, data, retryAfterSeconds);
      const parsed = authSessionListResponseSchema.safeParse(data);
      return parsed.success ? { ok: true, data: parsed.data.sessions } : invalidAnswer;
    }, signal),

  revokeSession: (sessionId: string): Promise<AccountResult<null>> =>
    withSessionRenewal(async () => {
      const { status, data, retryAfterSeconds } = await requestJson<Body>(
        `/api/auth/sessions/${encodeURIComponent(sessionId)}`,
        { method: 'DELETE' },
      );
      return status >= 400 ? refusalOf(status, data, retryAfterSeconds) : { ok: true, data: null };
    }),

  // Every other device of the member ends; zero ended (no other device left) is still a success.
  revokeOtherSessions: (): Promise<AccountResult<{ revokedCount: number }>> =>
    withSessionRenewal(async () => {
      const { status, data, retryAfterSeconds } = await requestJson<Body>(
        '/api/auth/sessions/revoke-others',
        { method: 'POST' },
      );
      if (status >= 400) return refusalOf(status, data, retryAfterSeconds);
      const parsed = authSessionRevokeOthersResponseSchema.safeParse(data);
      return parsed.success
        ? { ok: true, data: { revokedCount: parsed.data.revokedCount } }
        : invalidAnswer;
    }),

  changePassword: (currentPassword: string, newPassword: string): Promise<AccountResult<null>> =>
    withSessionRenewal(async () => {
      const { status, data, retryAfterSeconds } = await requestJson<Body>(
        '/api/auth/change-password',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword, newPassword }),
        },
      );
      if (status >= 400 || data.success !== true) {
        return refusalOf(status, data, retryAfterSeconds);
      }
      return { ok: true, data: null };
    }),

  // The email-code change (AU-R157): a code to the account's own address, its check, then the new password. The change
  // grant the check gives stays in the BFF's cookie, so none of these answers carries it.
  sendChangePasswordCode: (): Promise<AccountResult<null>> =>
    withSessionRenewal(async () => {
      const { status, data, retryAfterSeconds } = await requestJson<Body>(
        '/api/auth/send-change-password-code',
        { method: 'POST' },
      );
      if (status >= 400 || data.success !== true) {
        return refusalOf(status, data, retryAfterSeconds);
      }
      return { ok: true, data: null };
    }),

  verifyChangePasswordCode: (code: string): Promise<AccountResult<null>> =>
    withSessionRenewal(async () => {
      const { status, data, retryAfterSeconds } = await requestJson<Body>(
        '/api/auth/verify-change-password-code',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        },
      );
      if (status >= 400 || data.success !== true) {
        return refusalOf(status, data, retryAfterSeconds);
      }
      return { ok: true, data: null };
    }),

  changePasswordWithEmailCode: (newPassword: string): Promise<AccountResult<null>> =>
    withSessionRenewal(async () => {
      const { status, data, retryAfterSeconds } = await requestJson<Body>(
        '/api/auth/change-password/email-code',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newPassword }),
        },
      );
      if (status >= 400 || data.success !== true) {
        return refusalOf(status, data, retryAfterSeconds);
      }
      return { ok: true, data: null };
    }),

  // A success status whose body is not the contract is still an accepted deletion (`acceptedUnreadableAnswer`); a
  // refusal whose body is not JSON stays the refusal it is.
  deleteAccount: (password: string): Promise<AccountResult<AccountDeletionRequestAccepted>> =>
    withSessionRenewal(async () => {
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
      return parsed.success ? { ok: true, data: parsed.data } : acceptedUnreadableAnswer;
    }),
};
