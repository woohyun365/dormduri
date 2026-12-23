import type { NextRequest } from 'next/server';
import {
  recoveryEmailDeleteResponseSchema,
  recoveryEmailSaveRequestSchema,
  recoveryEmailSaveResponseSchema,
  recoveryEmailStatusResponseSchema,
} from '@repo/account-contract';
import {
  buildJsonResponse,
  forwardAuthRequest,
  getAuthTokenCookie,
  getForwardHeaders,
  parseStrictJsonRequest,
} from '@/app/api/_bff/auth';
import { refuseForeignOrigin } from '@/app/api/_bff/request-origin';

// The signed-in member's optional recovery address (`/auth/recovery-email`, AU-R159): the one kept, keeping or replacing
// it once the code sent to it is right, and deleting it. The two writes take the app's own page only (AU-R23).
export async function GET(request: NextRequest) {
  const token = getAuthTokenCookie(request);
  const { response, json } = await forwardAuthRequest(
    'GET',
    '/auth/recovery-email',
    undefined,
    {
      headers: getForwardHeaders(request, token ? { Authorization: `Bearer ${token}` } : undefined),
      signal: request.signal,
    },
    { requestHeaders: request.headers, responseSchema: recoveryEmailStatusResponseSchema },
  );
  return buildJsonResponse(response, json);
}

export async function POST(request: NextRequest) {
  const refused = refuseForeignOrigin(request);
  if (refused) return refused;
  const parsed = await parseStrictJsonRequest(
    request,
    recoveryEmailSaveRequestSchema,
    'INVALID_RECOVERY_EMAIL_SAVE_REQUEST',
  );
  if (!parsed.success) return parsed.response;
  const token = getAuthTokenCookie(request);
  const { response, json } = await forwardAuthRequest(
    'POST',
    '/auth/recovery-email',
    parsed.data,
    {
      headers: getForwardHeaders(request, token ? { Authorization: `Bearer ${token}` } : undefined),
      signal: request.signal,
    },
    { requestHeaders: request.headers, responseSchema: recoveryEmailSaveResponseSchema },
  );
  return buildJsonResponse(response, json);
}

export async function DELETE(request: NextRequest) {
  const refused = refuseForeignOrigin(request);
  if (refused) return refused;
  const token = getAuthTokenCookie(request);
  const { response, json } = await forwardAuthRequest(
    'DELETE',
    '/auth/recovery-email',
    undefined,
    {
      headers: getForwardHeaders(request, token ? { Authorization: `Bearer ${token}` } : undefined),
      signal: request.signal,
    },
    { requestHeaders: request.headers, responseSchema: recoveryEmailDeleteResponseSchema },
  );
  return buildJsonResponse(response, json);
}
