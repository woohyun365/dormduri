import type { NextRequest } from 'next/server';
import {
  recoveryEmailCodeRequestSchema,
  recoveryEmailCodeResponseSchema,
} from '@repo/account-contract';
import {
  buildJsonResponse,
  forwardAuthRequest,
  getAuthTokenCookie,
  getForwardHeaders,
  parseStrictJsonRequest,
} from '@/app/api/_bff/auth';
import { refuseForeignOrigin } from '@/app/api/_bff/request-origin';

// Mails a code to the address the signed-in member typed (`POST /auth/recovery-email/code`, AU-R159), for the app's own
// page only (AU-R23). A first address carries the optional consent.
export async function POST(request: NextRequest) {
  const refused = refuseForeignOrigin(request);
  if (refused) return refused;
  const parsed = await parseStrictJsonRequest(
    request,
    recoveryEmailCodeRequestSchema,
    'INVALID_RECOVERY_EMAIL_CODE_REQUEST',
  );
  if (!parsed.success) return parsed.response;
  const token = getAuthTokenCookie(request);
  const { response, json } = await forwardAuthRequest(
    'POST',
    '/auth/recovery-email/code',
    parsed.data,
    {
      headers: getForwardHeaders(request, token ? { Authorization: `Bearer ${token}` } : undefined),
      signal: request.signal,
    },
    { requestHeaders: request.headers, responseSchema: recoveryEmailCodeResponseSchema },
  );
  return buildJsonResponse(response, json);
}
