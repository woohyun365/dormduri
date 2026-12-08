import type { NextRequest } from 'next/server';
import { recordAuthMutationRequestInspection, resolveBrowserSession } from '@/app/api/_bff/auth';

export async function POST(request: NextRequest) {
  recordAuthMutationRequestInspection(request);
  return resolveBrowserSession(request);
}
