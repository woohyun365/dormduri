import type { NextRequest } from 'next/server';
import {
  encodeBffPathSegment,
  forwardBffRequest,
  resolveBffRouteParams,
  type BffRouteContext,
} from '@/app/api/_bff/forward';

type ReportRouteContext = BffRouteContext<{ reportId: string }>;

export async function GET(request: NextRequest, context: ReportRouteContext) {
  const { reportId } = await resolveBffRouteParams(context);
  return forwardBffRequest({
    request,
    operation: 'report.detail',
    method: 'GET',
    path: `/api/reports/${encodeBffPathSegment(reportId)}`,
    authenticated: true,
  });
}
