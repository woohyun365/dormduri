import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { realtimeApi } from './realtimeApi';
import {
  createRealtimeConnection,
  REST_MS,
  RETRY_DELAYS_MS,
  SETTLE_MS,
  STEADY_MS,
} from './realtimeConnection';

type Handler = (value?: unknown) => void;
class FakeSocket {
  connected = false;
  readonly handlers = new Map<string, Handler>();
  readonly disconnect = vi.fn(() => {
    this.connected = false;
  });
  constructor(
    readonly url: string,
    readonly options: Record<string, unknown>,
  ) {}
  on(event: string, handler: Handler) {
    this.handlers.set(event, handler);
  }
  removeAllListeners() {
    this.handlers.clear();
  }
  tell(event: string, value?: unknown) {
    if (event === 'connect') this.connected = true;
    if (event === 'disconnect') this.connected = false;
    this.handlers.get(event)?.(value);
  }
}

const sockets: FakeSocket[] = [];
vi.mock('socket.io-client', () => ({
  io: (url: string, options: Record<string, unknown>) => {
    const socket = new FakeSocket(url, options);
    sockets.push(socket);
    return socket;
  },
}));
vi.mock('./realtimeApi', () => ({
  realtimeApi: { takeTicket: vi.fn(), reportFailure: vi.fn() },
}));

const takeTicket = vi.mocked(realtimeApi.takeTicket);
const reportFailure = vi.mocked(realtimeApi.reportFailure);
const refused = (status: number, retryAfterSeconds?: number) => ({
  ok: false as const,
  status,
  retryAfterSeconds,
});

const onEvent = vi.fn();
const onOpen = vi.fn();
const onEnd = vi.fn();
const connect = () => {
  const connection = createRealtimeConnection({
    namespace: '/notifications',
    eventName: 'notification.event',
    onEvent,
    onOpen,
    onEnd,
  });
  connection.start();
  return connection;
};
const latest = () => {
  const socket = sockets.at(-1);
  if (!socket) throw new Error('no socket was opened');
  return socket;
};
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
async function open() {
  await pass(0);
  latest().tell('connect');
  await pass(SETTLE_MS);
}
async function blockEveryTry() {
  for (const delay of [0, ...RETRY_DELAYS_MS]) {
    await pass(delay);
    latest().tell('connect_error', new Error('websocket error'));
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  let taken = 0;
  takeTicket.mockImplementation(() =>
    Promise.resolve({
      ok: true,
      data: {
        ticket: `ticket-${(taken += 1)}`,
        expiresAt: '2026-12-22T01:00:00.000Z',
        socketOrigin: 'https://app.example.com',
      },
    }),
  );
});
afterEach(() => {
  sockets.length = 0;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe('createRealtimeConnection', () => {
  it('opens the namespace over a websocket with its own ticket and hands on its events', async () => {
    connect();
    await pass(0);
    expect(latest().url).toBe('https://app.example.com/notifications');
    expect(latest().options).toMatchObject({
      auth: { ticket: 'ticket-1' },
      transports: ['websocket'],
      reconnection: false,
    });

    latest().tell('connect');
    expect(onOpen).not.toHaveBeenCalled();
    await pass(SETTLE_MS);
    expect(onOpen).toHaveBeenCalledOnce();
    latest().tell('notification.event', { eventId: 'e1' });
    expect(onEvent).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1' });
  });

  it('keeps one connection however often it is started', async () => {
    const connection = connect();
    connection.start();
    await open();
    connection.start();
    await pass(REST_MS);
    expect(sockets).toHaveLength(1);
  });

  it('takes a new ticket after a drop and tells that it opened again', async () => {
    connect();
    await open();
    latest().tell('disconnect');
    await pass(RETRY_DELAYS_MS[0]);
    expect(latest().options).toMatchObject({ auth: { ticket: 'ticket-2' } });
    await open();
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it('counts a blocked websocket once, rests after the last try and tries again later', async () => {
    const connection = connect();
    await blockEveryTry();
    expect(sockets).toHaveLength(RETRY_DELAYS_MS.length + 1);
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith('WEBSOCKET_ERROR');

    connection.start();
    await pass(REST_MS - 1);
    connection.start();
    await pass(0);
    expect(sockets).toHaveLength(RETRY_DELAYS_MS.length + 1);
    await pass(1);
    connection.start();
    await pass(0);
    expect(sockets).toHaveLength(RETRY_DELAYS_MS.length + 2);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('names a connection that did not open in time', async () => {
    connect();
    await pass(0);
    latest().tell('connect_error', new Error('timeout'));
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith('CONNECT_TIMEOUT');
  });

  it('names an open connection that never came back', async () => {
    connect();
    await open();
    latest().tell('disconnect');
    for (const delay of RETRY_DELAYS_MS) {
      await pass(delay);
      latest().tell('connect_error', new Error('websocket error'));
    }
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith('RECONNECT_FAILED');
  });

  it('waits longer each time for a connection that opens and drops, until one holds', async () => {
    connect();
    await open();
    latest().tell('disconnect');
    await pass(RETRY_DELAYS_MS[0]);
    await open();
    latest().tell('disconnect');
    await pass(RETRY_DELAYS_MS[1] - 1);
    expect(sockets).toHaveLength(2);
    await pass(1);
    await open();
    await pass(STEADY_MS);
    latest().tell('disconnect');
    await pass(RETRY_DELAYS_MS[0]);
    expect(sockets).toHaveLength(4);
  });

  it('waits as long as the server asks when it is refused for coming too often', async () => {
    connect();
    await pass(0);
    latest().tell('connect');
    latest().tell('realtime.error', { code: 'REALTIME_RATE_LIMITED', retryAfterSeconds: 45 });
    latest().tell('disconnect');
    await pass(44_999);
    expect(sockets).toHaveLength(1);
    await pass(1);
    expect(sockets).toHaveLength(2);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('asks for a ticket again after a failure and as late as the refusal says', async () => {
    takeTicket.mockResolvedValueOnce(refused(503)).mockResolvedValueOnce(refused(429, 30));
    connect();
    await pass(RETRY_DELAYS_MS[0]);
    expect(takeTicket).toHaveBeenCalledTimes(2);
    await pass(29_999);
    expect(takeTicket).toHaveBeenCalledTimes(2);
    await pass(1);
    expect(sockets).toHaveLength(1);
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it.each([401, 403])(
    'ends without another try when the ticket is refused with %i',
    async (status) => {
      takeTicket.mockResolvedValueOnce(refused(status));
      connect();
      await pass(REST_MS);
      expect(takeTicket).toHaveBeenCalledOnce();
      expect(onEnd).toHaveBeenCalledOnce();
    },
  );

  it('takes one new ticket at once when the session ended, and follows its refusal', async () => {
    connect();
    await open();
    takeTicket.mockResolvedValueOnce(refused(401));
    latest().tell('realtime.disconnect', { reason: 'SESSION_ENDED' });
    latest().tell('disconnect');
    await pass(0);
    expect(takeTicket).toHaveBeenCalledTimes(2);
    expect(onEnd).toHaveBeenCalledOnce();
    await pass(REST_MS);
    expect(takeTicket).toHaveBeenCalledTimes(2);
  });

  it.each(['RECONSENT_REQUIRED', 'ACCOUNT_RESTRICTED'])(
    'does not reconnect after %s',
    async (reason) => {
      connect();
      await open();
      latest().tell('realtime.disconnect', { reason });
      latest().tell('disconnect');
      await pass(REST_MS);
      expect(takeTicket).toHaveBeenCalledOnce();
      expect(onEnd).toHaveBeenCalledOnce();
    },
  );

  it('counts nothing while the device is offline and starts again when asked', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const connection = connect();
    await pass(0);
    latest().tell('connect_error', new Error('websocket error'));
    await pass(REST_MS);
    expect(sockets).toHaveLength(1);
    expect(reportFailure).not.toHaveBeenCalled();
    connection.start();
    await pass(0);
    expect(sockets).toHaveLength(2);
  });

  it('closes the socket and stops waiting when it is stopped', async () => {
    const connection = connect();
    await open();
    const socket = latest();
    connection.stop();
    expect(socket.disconnect).toHaveBeenCalled();
    expect(socket.handlers.size).toBe(0);

    connection.start();
    connection.stop();
    await pass(REST_MS);
    expect(sockets).toHaveLength(1);
  });
});
