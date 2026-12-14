import type { NextRequest } from 'next/server';
import { authJourneySignalRequestSchema } from '@repo/account-contract';
import {
  buildJsonResponse,
  forwardAuthRequest,
  getForwardHeaders,
  parseStrictJsonRequest,
  pickAuthMutationResponseBody,
} from '@/app/api/_bff/auth';

// The browser's journey signal: the step name alone goes on to the API counter. No cookie, session or authorization
// goes with it. The visitor's address goes only as the one `x-forwarded-for` value the public edge wrote, which the API
// rate limit keys on and nothing records.
export async function POST(request: NextRequest) {
  const parsed = await parseStrictJsonRequest(
    request,
    authJourneySignalRequestSchema,
    'INVALID_JOURNEY_SIGNAL_REQUEST',
  );
  if (!parsed.success) {
    return parsed.response;
  }

  const { response, json } = await forwardAuthRequest(
    'POST',
    '/auth/journey/signal',
    parsed.data,
    { headers: getForwardHeaders(request) },
    { requestHeaders: request.headers, operation: 'auth.journey.signal' },
  );
  return buildJsonResponse(response, pickAuthMutationResponseBody(json));
}
