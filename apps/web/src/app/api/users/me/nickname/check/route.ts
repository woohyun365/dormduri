import {
  currentUserNicknameCheckRequestSchema,
  currentUserNicknameCheckResponseSchema,
} from '@repo/account-contract';
import type { NextRequest } from 'next/server';
import { forwardValidatedBffRequest } from '@/app/api/_bff/forward';
import { buildSafeBffErrorResponse } from '@/app/api/_bff/security';

const UPSTREAM_NICKNAME_CHECK_PATH = '/api/users/me/nickname/check';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  }

  const parsedBody = currentUserNicknameCheckRequestSchema.safeParse(body);
  if (!parsedBody.success) {
    return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  }

  return forwardValidatedBffRequest({
    request,
    method: 'POST',
    path: UPSTREAM_NICKNAME_CHECK_PATH,
    operation: 'user.nickname.check',
    authenticated: true,
    bodyMode: 'json',
    body: JSON.stringify(parsedBody.data),
    responseSchema: currentUserNicknameCheckResponseSchema,
  });
}
