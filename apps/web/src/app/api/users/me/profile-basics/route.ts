import {
  correctProfileBasicsRequestSchema,
  profileBasicsEditStateSchema,
} from '@repo/account-contract';
import { currentUserResponseSchema } from '@repo/shared/current-user';
import type { NextRequest } from 'next/server';
import { forwardValidatedBffRequest } from '@/app/api/_bff/forward';
import { buildSafeBffErrorResponse } from '@/app/api/_bff/security';

const UPSTREAM_PROFILE_BASICS_PATH = '/api/users/me/profile-basics';

export function GET(request: NextRequest) {
  return forwardValidatedBffRequest({
    request,
    method: 'GET',
    path: UPSTREAM_PROFILE_BASICS_PATH,
    operation: 'user.profile_basics.read',
    authenticated: true,
    responseSchema: profileBasicsEditStateSchema,
  });
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  }

  const parsedBody = correctProfileBasicsRequestSchema.safeParse(body);
  if (!parsedBody.success) {
    return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  }

  return forwardValidatedBffRequest({
    request,
    method: 'PATCH',
    path: UPSTREAM_PROFILE_BASICS_PATH,
    operation: 'user.profile_basics.correct',
    authenticated: true,
    bodyMode: 'json',
    body: JSON.stringify(parsedBody.data),
    responseSchema: currentUserResponseSchema,
  });
}
