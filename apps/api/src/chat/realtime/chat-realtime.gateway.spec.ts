import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REALTIME_ERROR_EVENT } from '@repo/shared/realtime';
import { CHAT_REALTIME_PROVIDERS } from '../composition/chat.providers.js';
import { CHAT_REALTIME_ERROR_EVENT_NAME } from './chat-realtime.constants.js';
import { ChatRealtimeGateway } from './chat-realtime.gateway.js';
import { RealtimeConnectionRegistry } from '#platform/realtime/lifetime/realtime-connection-registry.service.js';
import { RealtimeMetricsService } from '#platform/realtime/observability/realtime.metrics.js';
import { ChatRealtimeMetricsService } from './chat-realtime.metrics.js';

type TestSocket = {
  id: string;
  conn: { remoteAddress: string };
  handshake: {
    address: string;
    auth: { ticket?: string };
    headers: Record<string, string>;
    query: Record<string, string>;
  };
  data: {
    authUser?: {
      id: string;
      sessionId: string;
      accountKind: 'member' | 'synthetic';
    };
    registeredRealtimeUserId?: string;
  };
  join: (room: string) => Promise<void>;
  leave: (room: string) => Promise<void>;
  emit: (event: string, payload: unknown) => void;
  disconnect: (close: boolean) => void;
};

function createSocket(ticket: string | null = 'ticket-1'): TestSocket {
  const join = vi.fn((_room: string) => Promise.resolve());
  const leave = vi.fn((_room: string) => Promise.resolve());
  const emit = vi.fn((_event: string, _payload: unknown) => undefined);
  const disconnect = vi.fn((_close: boolean) => undefined);

  return {
    id: 'socket-1',
    conn: { remoteAddress: '10.0.0.2' },
    handshake: {
      address: '203.0.113.10',
      auth: ticket ? { ticket } : {},
      headers: { 'x-forwarded-for': '203.0.113.10' },
      query: {},
    },
    data: {},
    join,
    leave,
    emit,
    disconnect,
  } satisfies TestSocket;
}

describe('ChatRealtimeGateway', () => {
  const authUser = {
    id: 'user-1',
    sessionId: 'session-1',
    accountKind: 'member' as const,
  };
  const authService = {
    consumeTicket: vi.fn(),
    canSubscribeThread: vi.fn(),
  };
  const connectionLimiter = {
    resolveRequestIp: vi.fn(),
    consumeConnectIp: vi.fn(),
    consumeConnectUser: vi.fn(),
    tryRegisterUserSocket: vi.fn(),
    unregisterUserSocket: vi.fn(),
  };
  const publisher = {
    bindServer: vi.fn(),
  };
  const rateLimiter = {
    consumeThreadSubscription: vi.fn(),
  };
  let metrics: ChatRealtimeMetricsService;
  let gateway: ChatRealtimeGateway;

  beforeEach(() => {
    vi.clearAllMocks();
    for (const method of [
      'consumeConnectIp',
      'consumeConnectUser',
      'tryRegisterUserSocket',
    ] as const) {
      connectionLimiter[method].mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
    }
    rateLimiter.consumeThreadSubscription.mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
      scope: 'chat:ws:subscribe:socket',
    });
    connectionLimiter.resolveRequestIp.mockReturnValue('203.0.113.10');
    metrics = new ChatRealtimeMetricsService();
    gateway = new ChatRealtimeGateway(
      connectionLimiter as never,
      new RealtimeMetricsService(),
      authService,
      new RealtimeConnectionRegistry(),
      authService as never,
      publisher as never,
      metrics,
      rateLimiter as never,
    );
  });

  it('afterInit은 publisher에 Socket.IO server를 bind한다', () => {
    const server = { to: vi.fn() };

    gateway.afterInit(server as never);

    expect(publisher.bindServer).toHaveBeenCalledWith(server);
  });

  it('chat namespace 연결은 platform 연결 인증으로 ticket을 소비하고 user room에 join한다', async () => {
    authService.consumeTicket.mockResolvedValueOnce(authUser);
    const socket = createSocket('ticket-1');

    await gateway.handleConnection(socket as never);

    expect(authService.consumeTicket).toHaveBeenCalledWith('ticket-1');
    expect(socket.data.authUser).toBe(authUser);
    expect(socket.join).toHaveBeenCalledWith('user:user-1');
  });

  it('chat namespace 등록은 합성 계정을 허용하지 않아 합성 계정 ticket 연결을 거부한다', async () => {
    expect(CHAT_REALTIME_PROVIDERS).toContain(ChatRealtimeGateway);
    authService.consumeTicket.mockResolvedValueOnce({ ...authUser, accountKind: 'synthetic' });
    const socket = createSocket('ticket-1');

    await gateway.handleConnection(socket as never);

    expect(authService.consumeTicket).toHaveBeenCalledWith('ticket-1');
    expect(socket.emit).toHaveBeenCalledWith(REALTIME_ERROR_EVENT, {
      code: 'REALTIME_UNAUTHENTICATED',
    });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(socket.join).not.toHaveBeenCalled();
    expect(socket.data.authUser).toBeUndefined();
    expect(connectionLimiter.consumeConnectUser).not.toHaveBeenCalled();
  });

  it('authorized thread subscribe는 thread room에 join한다', async () => {
    authService.canSubscribeThread.mockResolvedValueOnce(true);
    const socket = createSocket();
    socket.data.authUser = authUser;

    await expect(
      gateway.subscribeThread(socket as never, { threadId: ' thread-1 ' }),
    ).resolves.toEqual({
      ok: true,
      threadId: 'thread-1',
    });

    expect(rateLimiter.consumeThreadSubscription).toHaveBeenCalledWith({ socketId: 'socket-1' });
    expect(authService.canSubscribeThread).toHaveBeenCalledWith(authUser, 'thread-1');
    expect(socket.join).toHaveBeenCalledWith('thread:thread-1');
  });

  it('authenticated thread unsubscribe는 thread room에서 leave한다', async () => {
    const socket = createSocket();
    socket.data.authUser = authUser;

    await expect(
      gateway.unsubscribeThread(socket as never, { threadId: ' thread-1 ' }),
    ).resolves.toEqual({
      ok: true,
      threadId: 'thread-1',
    });

    expect(rateLimiter.consumeThreadSubscription).toHaveBeenCalledWith({ socketId: 'socket-1' });
    expect(socket.leave).toHaveBeenCalledWith('thread:thread-1');
  });

  it('unauthorized thread subscribe는 join하지 않고 거절한다', async () => {
    authService.canSubscribeThread.mockResolvedValueOnce(false);
    const socket = createSocket();
    socket.data.authUser = authUser;

    await expect(
      gateway.subscribeThread(socket as never, { threadId: 'thread-2' }),
    ).resolves.toEqual({
      ok: false,
      reason: 'UNAUTHORIZED_THREAD',
    });

    expect(rateLimiter.consumeThreadSubscription).toHaveBeenCalledWith({
      socketId: 'socket-1',
      failed: true,
    });
    expect(socket.join).not.toHaveBeenCalled();
    expect(metrics.snapshot().subscribeRejections).toMatchObject({
      UNAUTHORIZED_THREAD: 1,
    });
  });

  it('invalid thread subscribe는 payload 없이 거절 metric만 남기고 join하지 않는다', async () => {
    const socket = createSocket();
    socket.data.authUser = authUser;

    await expect(gateway.subscribeThread(socket as never, {})).resolves.toEqual({
      ok: false,
      reason: 'INVALID_REQUEST',
    });

    expect(rateLimiter.consumeThreadSubscription).toHaveBeenCalledWith({
      socketId: 'socket-1',
      failed: true,
    });
    expect(authService.canSubscribeThread).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
    expect(metrics.snapshot().subscribeRejections).toMatchObject({
      INVALID_REQUEST: 1,
    });
  });

  it('thread subscribe churn limiter 초과 시 membership check 없이 disconnect한다', async () => {
    rateLimiter.consumeThreadSubscription.mockReturnValueOnce({
      allowed: false,
      retryAfterSeconds: 5,
      scope: 'chat:ws:subscribe:failure',
    });
    const socket = createSocket();
    socket.data.authUser = authUser;

    await expect(gateway.subscribeThread(socket as never, {})).resolves.toEqual({
      ok: false,
      reason: 'RATE_LIMITED',
    });

    expect(authService.canSubscribeThread).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith(CHAT_REALTIME_ERROR_EVENT_NAME, {
      code: 'CHAT_REALTIME_RATE_LIMITED',
      retryAfterSeconds: 5,
    });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(metrics.snapshot().rateLimitRejections).toMatchObject({
      'chat:ws:subscribe:failure': 1,
    });
  });
});
