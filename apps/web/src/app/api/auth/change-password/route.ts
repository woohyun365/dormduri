import type { ChangePasswordRequest } from '@repo/account-contract';
import { changePasswordResponseSchema } from '@repo/account-contract';
import { createAuthenticatedForwardPostHandler } from '@/app/api/_bff/auth';

export const POST = createAuthenticatedForwardPostHandler<ChangePasswordRequest>(
  '/auth/change-password',
  {
    setAuthCookieFromAccessToken: true,
    responseSchema: changePasswordResponseSchema,
  },
);
