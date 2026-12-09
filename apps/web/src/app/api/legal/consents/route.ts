import type { NextRequest } from 'next/server';
import { legalPendingConsentsResponseSchema } from '@repo/legal-contract';
import { forwardValidatedBffRequest } from '@/app/api/_bff/forward';

// Records the member's reconsent (`POST /api/legal/consents`); the API answers with what is still pending.
export async function POST(request: NextRequest) {
  const response = await forwardValidatedBffRequest({
    request,
    operation: 'legal.consent.record',
    method: 'POST',
    path: '/api/legal/consents',
    authenticated: true,
    bodyMode: 'json',
    responseSchema: legalPendingConsentsResponseSchema,
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
