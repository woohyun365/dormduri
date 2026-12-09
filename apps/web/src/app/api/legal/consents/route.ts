import type { NextRequest } from 'next/server';
import {
  legalConsentRecordRequestSchema,
  legalPendingConsentsResponseSchema,
} from '@repo/legal-contract';
import { forwardValidatedBffRequest } from '@/app/api/_bff/forward';
import { buildSafeBffErrorResponse } from '@/app/api/_bff/security';

// Records the member's reconsent (`POST /api/legal/consents`); the API answers with what is still pending. Only an
// `application/json` body that is the consent request contract goes upstream, re-serialized. A form or `text/plain`
// post, which another origin can send without a CORS preflight, never records a consent, and the Web app grants no
// cross-origin preflight.
export async function POST(request: NextRequest) {
  const consentRequest = await readConsentRequest(request);
  if (!consentRequest) {
    return withNoStore(buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400));
  }

  const response = await forwardValidatedBffRequest({
    request,
    operation: 'legal.consent.record',
    method: 'POST',
    path: '/api/legal/consents',
    authenticated: true,
    bodyMode: 'json',
    body: JSON.stringify(consentRequest),
    responseSchema: legalPendingConsentsResponseSchema,
  });
  return withNoStore(response);
}

async function readConsentRequest(request: NextRequest) {
  const mediaType = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (mediaType !== 'application/json') {
    return undefined;
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return undefined;
  }
  const parsed = legalConsentRecordRequestSchema.safeParse(body);
  return parsed.success ? parsed.data : undefined;
}

function withNoStore<T extends Response>(response: T): T {
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
