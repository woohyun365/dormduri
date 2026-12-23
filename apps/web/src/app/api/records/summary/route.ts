import type { NextRequest } from 'next/server';
import { forwardBffRequest } from '@/app/api/_bff/forward';

export async function GET(request: NextRequest) {
  return forwardBffRequest({
    request,
    operation: 'record.summary',
    method: 'GET',
    path: '/api/records/summary',
    authenticated: true,
  });
}
