import type { NextRequest } from 'next/server';
import { legalPendingConsentsResponseSchema } from '@repo/legal-contract';
import { forwardValidatedBffRequest } from '@/app/api/_bff/forward';

// The kinds the signed-in member must consent to again (`GET /api/legal/consents/pending`).
export async function GET(request: NextRequest) {
  const response = await forwardValidatedBffRequest({
    request,
    operation: 'legal.consent.pending',
    method: 'GET',
    path: '/api/legal/consents/pending',
    authenticated: true,
    responseSchema: legalPendingConsentsResponseSchema,
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
