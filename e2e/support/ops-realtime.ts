import { createRequire } from 'node:module';
import { expect, type Page } from '@playwright/test';
import {
  REALTIME_DISCONNECT_EVENT,
  REALTIME_ERROR_EVENT,
  realtimeBrowserTicketResponseSchema,
} from '@repo/shared/realtime';
import type { io } from 'socket.io-client';
import { queryRunSchema } from './ops-database';

const SOCKET_CLIENT_BUNDLE = createRequire(__filename).resolve(
  'socket.io-client/dist/socket.io.js',
);

export interface RealtimeEventRecord {
  readonly event: string;
  readonly payload?: unknown;
}

interface SocketWindow {
  io: typeof io;
  opsRealtimeEvents: RealtimeEventRecord[];
}

/** Asks the Web BFF for a realtime ticket from inside the page, with the page's own session cookie. */
export function requestTicket(page: Page): Promise<{ status: number; body: unknown }> {
  return page.evaluate(async () => {
    const response = await fetch('/api/realtime/tickets', { method: 'POST' });
    return { status: response.status, body: (await response.json()) as unknown };
  });
}

/**
 * Opens a realtime namespace from inside the page: the browser sends its own Origin and the ticket comes from the page's
 * session, as in production. Returns the socket origin of the ticket response; what arrives is read with
 * `realtimeEvents`.
 */
export async function openRealtime(page: Page, namespace: string): Promise<string> {
  const { status, body } = await requestTicket(page);
  expect(status, 'the ticket route answers a signed-in member').toBe(201);
  const { ticket, socketOrigin } = realtimeBrowserTicketResponseSchema.parse(body);
  await page.addScriptTag({ path: SOCKET_CLIENT_BUNDLE });
  await page.evaluate(
    ({ url, auth, events }) => {
      const target = window as unknown as SocketWindow;
      const received: RealtimeEventRecord[] = [];
      target.opsRealtimeEvents = received;
      const socket = target.io(url, { auth, transports: ['websocket'], reconnection: false });
      socket.on('connect', () => received.push({ event: 'connect' }));
      socket.on('connect_error', (error) =>
        received.push({ event: 'connect_error', payload: error.message }),
      );
      socket.on('disconnect', (reason) => received.push({ event: 'disconnect', payload: reason }));
      for (const event of events) {
        socket.on(event, (payload: unknown) => received.push({ event, payload }));
      }
    },
    {
      url: `${socketOrigin}${namespace}`,
      auth: { ticket },
      events: [REALTIME_ERROR_EVENT, REALTIME_DISCONNECT_EVENT],
    },
  );
  return socketOrigin;
}

/** Everything the page's socket has reported so far, in order. */
export function realtimeEvents(page: Page): Promise<readonly RealtimeEventRecord[]> {
  return page.evaluate(() => (window as unknown as SocketWindow).opsRealtimeEvents);
}

/**
 * Waits until the API has taken every ticket of the member. Socket.IO reports `connect` before the API has read the
 * ticket, and a ticket's row leaves the database when it is used.
 */
export async function waitForTicketsUsed(email: string): Promise<void> {
  await expect
    .poll(
      () =>
        queryRunSchema(
          `SELECT ticket."expiresAt" FROM "AuthRealtimeTicket" ticket
             JOIN "UserAccount" member ON member.id = ticket."userId"
            WHERE member."emailNormalized" = $1`,
          [email.toLowerCase()],
        ),
      { message: 'the API used the realtime ticket' },
    )
    .toEqual([]);
}
