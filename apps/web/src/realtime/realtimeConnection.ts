import {
  REALTIME_DISCONNECT_EVENT,
  REALTIME_ERROR_EVENT,
  realtimeDisconnectEventSchema,
  realtimeErrorEventSchema,
  type RealtimeConnectionFailureReason,
} from '@repo/shared/realtime';
import { io, type Socket } from 'socket.io-client';
import { realtimeApi } from './realtimeApi';

/** The waits before each new try, each spread by half either way so a restarted server is not met by everyone at once. */
export const RETRY_DELAYS_MS = [2_000, 8_000, 20_000, 60_000] as const;
/** After the last try, how long `start` stays without effect: a network that blocks websockets blocks them for a while. */
export const REST_MS = 5 * 60_000;
/** The server refuses a connection, or puts it in the member's room, just after it opened. */
export const SETTLE_MS = 1_000;
/** How long a connection has to hold before its next loss counts as the first failure again. */
export const STEADY_MS = 60_000;
export const CONNECT_TIMEOUT_MS = 10_000;

export type RealtimeConnection = {
  /** Connects unless a connection is open, on its way or resting after its last try. */
  readonly start: () => void;
  readonly stop: () => void;
};

export type RealtimeConnectionOptions = {
  /** The Socket.IO namespace, e.g. '/notifications'. */
  readonly namespace: string;
  readonly eventName: string;
  readonly onEvent: (event: unknown) => void;
  /** The server took the connection: what was sent while there was none is read again now. */
  readonly onOpen: () => void;
  /** The session may not hold a connection any more. The next read of the page says why (login, reconsent). */
  readonly onEnd: () => void;
};

// One Socket.IO namespace over a websocket, for a browser that may lose it at any time. A ticket opens one connection,
// so Socket.IO's own reconnection stays off and every try takes a new ticket. A connection that fails or drops is tried
// again after RETRY_DELAYS_MS and then left alone; the page keeps working on its own reads. The server's reason for
// closing decides the rest: an ended session tries once more at once (this browser may hold a newer one), a restricted
// member or one who owes a reconsent does not.
export function createRealtimeConnection({
  namespace,
  eventName,
  onEvent,
  onOpen,
  onEnd,
}: RealtimeConnectionOptions): RealtimeConnection {
  /** The running series of tries; stopping it makes everything it still waits for do nothing. */
  let series: AbortController | null = null;
  let restUntil = 0;
  const reported = new Set<RealtimeConnectionFailureReason>();

  function report(reason: RealtimeConnectionFailureReason) {
    if (reported.has(reason)) return;
    reported.add(reason);
    realtimeApi.reportFailure(reason);
  }

  function start() {
    if (series || Date.now() < restUntil) return;
    const own = new AbortController();
    const { signal } = own;
    series = own;
    let failures = 0;
    let wasOpen = false;

    function wait(ms: number, then: () => void) {
      const timer = setTimeout(then, ms);
      signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    }

    function finish() {
      own.abort();
      if (series === own) series = null;
    }

    function retry(reason: RealtimeConnectionFailureReason | null, atLeastMs = 0) {
      if (signal.aborted) return;
      // Without a network nothing is wrong with the websocket; the page starts again once it is back.
      if (navigator.onLine === false) return finish();
      if (reason && !wasOpen) report(reason);
      const delay = RETRY_DELAYS_MS[failures];
      failures += 1;
      if (delay === undefined) {
        if (wasOpen) report('RECONNECT_FAILED');
        restUntil = Date.now() + REST_MS;
        finish();
        return;
      }
      wait(Math.max(delay * (0.5 + Math.random()), atLeastMs), () => void connect());
    }

    async function connect() {
      const answer = await realtimeApi.takeTicket(signal).catch(() => null);
      if (signal.aborted) return;
      if (!answer) return retry(null);
      if (!answer.ok) {
        if (answer.status !== 401 && answer.status !== 403) {
          return retry(null, (answer.retryAfterSeconds ?? 0) * 1_000);
        }
        finish();
        onEnd();
        return;
      }
      const { socketOrigin, ticket } = answer.data;
      open(
        io(`${socketOrigin}${namespace}`, {
          auth: { ticket },
          transports: ['websocket'],
          reconnection: false,
          forceNew: true,
          timeout: CONNECT_TIMEOUT_MS,
        }),
      );
    }

    function open(socket: Socket) {
      let closing: 'retry' | 'again' | 'end' = 'retry';
      let atLeastMs = 0;
      let openedAt: number | null = null;
      const close = () => {
        socket.removeAllListeners();
        socket.disconnect();
      };
      signal.addEventListener('abort', close, { once: true });

      socket.on('connect', () => {
        wait(SETTLE_MS, () => {
          if (!socket.connected) return;
          openedAt = Date.now();
          wasOpen = true;
          onOpen();
        });
      });
      socket.on(eventName, onEvent);
      socket.on(REALTIME_ERROR_EVENT, (event: unknown) => {
        const error = realtimeErrorEventSchema.safeParse(event);
        if (error.success && error.data.code === 'REALTIME_RATE_LIMITED') {
          atLeastMs = error.data.retryAfterSeconds * 1_000;
        }
      });
      socket.on(REALTIME_DISCONNECT_EVENT, (event: unknown) => {
        const notice = realtimeDisconnectEventSchema.safeParse(event);
        if (notice.success) closing = notice.data.reason === 'SESSION_ENDED' ? 'again' : 'end';
      });
      socket.on('connect_error', (error: Error) => {
        signal.removeEventListener('abort', close);
        close();
        retry(error.message === 'timeout' ? 'CONNECT_TIMEOUT' : 'WEBSOCKET_ERROR');
      });
      socket.on('disconnect', () => {
        signal.removeEventListener('abort', close);
        close();
        if (openedAt !== null && Date.now() - openedAt >= STEADY_MS) failures = 0;
        if (closing === 'end') {
          finish();
          onEnd();
        } else if (closing === 'again' && openedAt !== null) void connect();
        else retry(null, atLeastMs);
      });
    }

    void connect();
  }

  function stop() {
    series?.abort();
    series = null;
  }

  return { start, stop };
}
