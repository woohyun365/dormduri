import type { NextRequest } from 'next/server';
import { findEmailCodeRequestSchema, findEmailCodeResponseSchema } from '@repo/account-contract';
import {
  buildJsonResponse,
  forwardAuthRequest,
  getForwardHeaders,
  parseStrictJsonRequest,
} from '@/app/api/_bff/auth';
import { refuseForeignOrigin } from '@/app/api/_bff/request-origin';

// Asks for a code to a recovery address, signed out (`POST /auth/find-email/code`, AU-R160), for the app's own page only
// (AU-R23). The answer is one success for any address; the contract has no field that could tell them apart.
export async function POST(request: NextRequest) {
  const refused = refuseForeignOrigin(request);
  if (refused) return refused;
  const parsed = await parseStrictJsonRequest(
    request,
    findEmailCodeRequestSchema,
    'INVALID_FIND_EMAIL_CODE_REQUEST',
  );
  if (!parsed.success) return parsed.response;
  const { response, json } = await forwardAuthRequest(
    'POST',
    '/auth/find-email/code',
    parsed.data,
    { headers: getForwardHeaders(request), signal: request.signal },
    { requestHeaders: request.headers, responseSchema: findEmailCodeResponseSchema },
  );
  return buildJsonResponse(response, json);
}
