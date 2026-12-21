import type { NextRequest } from 'next/server';
import { realtimeConnectionFailureSignalSchema } from '@repo/shared/realtime';
import { forwardBffRequest } from '@/app/api/_bff/forward';
import { buildSafeBffErrorResponse } from '@/app/api/_bff/security';

// A browser that could not hold a realtime connection says why: the reason alone goes on to the API counter. No cookie,
// session or authorization goes with it. The visitor's address goes only as the one `x-forwarded-for` value the public
// edge wrote, which the API rate limit keys on and nothing records.
export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => undefined);
  const parsed = realtimeConnectionFailureSignalSchema.safeParse(body);
  if (!parsed.success) {
    return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  }

  return forwardBffRequest({
    request,
    operation: 'realtime.connection_failure.report',
    method: 'POST',
    path: '/api/realtime/connection-failures',
    bodyMode: 'json',
    body: JSON.stringify(parsed.data),
  });
}
