import type { NextRequest } from 'next/server';
import {
  encodeBffPathSegment,
  forwardBffRequest,
  resolveBffRouteParams,
  type BffRouteContext,
} from '@/app/api/_bff/forward';

type EnforcementRouteContext = BffRouteContext<{ enforcementNoticeId: string }>;

export async function GET(request: NextRequest, context: EnforcementRouteContext) {
  const { enforcementNoticeId } = await resolveBffRouteParams(context);
  return forwardBffRequest({
    request,
    operation: 'enforcement.detail',
    method: 'GET',
    path: `/api/enforcements/${encodeBffPathSegment(enforcementNoticeId)}`,
    authenticated: true,
  });
}
