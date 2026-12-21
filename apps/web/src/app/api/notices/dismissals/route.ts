import { AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED_CODE } from '@repo/account-contract';
import {
  createGlobalNoticeDismissalRequestSchema,
  globalNoticeDismissalListResponseSchema,
  type GlobalNoticeDismissalListResponse,
} from '@repo/shared/notices';
import { NextResponse, type NextRequest } from 'next/server';
import { forwardBffRequest, forwardValidatedBffRequest } from '@/app/api/_bff/forward';
import { refuseForeignOrigin } from '@/app/api/_bff/request-origin';
import { buildSafeBffErrorResponse } from '@/app/api/_bff/security';

const UPSTREAM_NOTICE_DISMISSALS_PATH = '/api/notices/dismissals';

export async function GET(request: NextRequest) {
  const response = await forwardValidatedBffRequest({
    request,
    method: 'GET',
    path: UPSTREAM_NOTICE_DISMISSALS_PATH,
    operation: 'notice.dismissal.list',
    authenticated: true,
    responseSchema: globalNoticeDismissalListResponseSchema,
  });
  // A check account (synthetic) keeps no member record, so it closed nothing.
  if (response.status === 403) {
    const refusal = (await response.clone().json()) as { code?: unknown };
    if (refusal.code === AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED_CODE) {
      return NextResponse.json({ noticeIds: [] } satisfies GlobalNoticeDismissalListResponse);
    }
  }
  return response;
}

export async function POST(request: NextRequest) {
  const refusal = refuseForeignOrigin(request);
  if (refusal) return refusal;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  }

  const parsed = createGlobalNoticeDismissalRequestSchema.safeParse(body);
  if (!parsed.success) {
    return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  }

  return forwardBffRequest({
    request,
    method: 'POST',
    path: UPSTREAM_NOTICE_DISMISSALS_PATH,
    operation: 'notice.dismissal.create',
    authenticated: true,
    bodyMode: 'json',
    body: JSON.stringify(parsed.data),
  });
}
