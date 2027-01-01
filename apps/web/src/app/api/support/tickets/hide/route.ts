import { hideSupportTicketsResponseSchema } from '@repo/shared/support';
import type { NextRequest } from 'next/server';
import { forwardBffRequest } from '@/app/api/_bff/forward';

export async function POST(request: NextRequest) {
  return forwardBffRequest({
    request,
    operation: 'support.ticket.hide',
    method: 'POST',
    path: '/api/support/tickets/hide',
    authenticated: true,
    bodyMode: 'json',
    responseSchema: hideSupportTicketsResponseSchema,
  });
}
