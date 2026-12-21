import type { NextRequest } from 'next/server';
import {
  realtimeBrowserTicketResponseSchema,
  realtimeTicketResponseSchema,
} from '@repo/shared/realtime';
import { forwardValidatedBffRequest } from '@/app/api/_bff/forward';
import { getWebEnv } from '@/config/env';

// The API issues the ticket; the BFF adds where the browser opens the socket, because the browser bundle holds no
// target address.
const browserTicketSchema = realtimeTicketResponseSchema
  .transform((issued) => ({ ...issued, socketOrigin: getWebEnv().realtimeSocketOrigin }))
  .pipe(realtimeBrowserTicketResponseSchema);

export async function POST(request: NextRequest) {
  return forwardValidatedBffRequest({
    request,
    operation: 'realtime.ticket.issue',
    method: 'POST',
    path: '/api/realtime/tickets',
    authenticated: true,
    responseSchema: browserTicketSchema,
  });
}
