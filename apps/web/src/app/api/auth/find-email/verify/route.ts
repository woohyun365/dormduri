import type { NextRequest } from 'next/server';
import {
  findEmailVerifyRequestSchema,
  findEmailVerifyResponseSchema,
} from '@repo/account-contract';
import {
  buildJsonResponse,
  forwardAuthRequest,
  getForwardHeaders,
  parseStrictJsonRequest,
} from '@/app/api/_bff/auth';
import { refuseForeignOrigin } from '@/app/api/_bff/request-origin';

// Checks the code sent to a recovery address, signed out (`POST /auth/find-email/verify`, AU-R160), for the app's own page
// only (AU-R23): the login address for a right code, one failure for anything else. Nothing of it goes into a cookie.
export async function POST(request: NextRequest) {
  const refused = refuseForeignOrigin(request);
  if (refused) return refused;
  const parsed = await parseStrictJsonRequest(
    request,
    findEmailVerifyRequestSchema,
    'INVALID_FIND_EMAIL_VERIFY_REQUEST',
  );
  if (!parsed.success) return parsed.response;
  const { response, json } = await forwardAuthRequest(
    'POST',
    '/auth/find-email/verify',
    parsed.data,
    { headers: getForwardHeaders(request), signal: request.signal },
    { requestHeaders: request.headers, responseSchema: findEmailVerifyResponseSchema },
  );
  return buildJsonResponse(response, json);
}
