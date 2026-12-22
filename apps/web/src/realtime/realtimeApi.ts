import {
  realtimeBrowserTicketResponseSchema,
  type RealtimeBrowserTicketResponse,
  type RealtimeConnectionFailureReason,
} from '@repo/shared/realtime';
import { signedInRequest, type AccountResult } from '@/auth/api';

export const realtimeApi = {
  /** A ticket opens one connection; every connection takes its own. */
  takeTicket: (signal: AbortSignal): Promise<AccountResult<RealtimeBrowserTicketResponse>> =>
    signedInRequest('/api/realtime/tickets', realtimeBrowserTicketResponseSchema, {
      method: 'POST',
      signal,
    }),

  /** Counts a connection the browser could not hold. It names no member, and nothing waits for its answer. */
  reportFailure: (reason: RealtimeConnectionFailureReason): void => {
    void fetch('/api/realtime/connection-failures', {
      method: 'POST',
      credentials: 'omit',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    }).catch(() => undefined);
  },
};
