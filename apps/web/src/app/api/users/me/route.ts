import { updateCurrentUserRequestSchema } from '@repo/account-contract';
import {
  currentUserResponseSchema,
  updateCurrentUserResponseSchema,
} from '@repo/shared/current-user';
import type { NextRequest } from 'next/server';
import { forwardValidatedBffRequest } from '@/app/api/_bff/forward';
import { buildSafeBffErrorResponse } from '@/app/api/_bff/security';

const UPSTREAM_CURRENT_USER_PATH = '/api/users/me';

export function GET(request: NextRequest) {
  return forwardValidatedBffRequest({
    request,
    method: 'GET',
    path: UPSTREAM_CURRENT_USER_PATH,
    operation: 'user.current.read',
    authenticated: true,
    responseSchema: currentUserResponseSchema,
  });
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  }

  const parsedBody = updateCurrentUserRequestSchema.safeParse(body);
  if (!parsedBody.success) {
    return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  }

  return forwardValidatedBffRequest({
    request,
    method: 'PATCH',
    path: UPSTREAM_CURRENT_USER_PATH,
    operation: 'user.current.update',
    authenticated: true,
    bodyMode: 'json',
    body: JSON.stringify(parsedBody.data),
    responseSchema: updateCurrentUserResponseSchema,
  });
}
