import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REALTIME_ERROR_EVENT } from '@repo/shared/realtime';
import { RealtimeConnectionRegistry } from '../lifetime/realtime-connection-registry.service.js';
import { registerRealtimeNamespace } from '../namespaces/register-realtime-namespace.js';
import { RealtimeMetricsService } from '../observability/realtime.metrics.js';
import type { RealtimeConnectionLimiterService } from './realtime-connection-limiter.service.js';
import { RealtimeGatewayBase } from './realtime-gateway.base.js';
import type { RealtimeTicketConsumerPort } from './realtime-ticket-consumer.port.js';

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

function createQueryTicketSocket(ticket: string): TestSocket {
  return {
    ...createSocket(null),
    handshake: {
      address: '203.0.113.10',
      auth: {},
      headers: { 'x-forwarded-for': '203.0.113.10' },
      query: { ticket },
    },
  };
}

class TestGateway extends RealtimeGatewayBase {
  constructor(
    connectionLimiter: RealtimeConnectionLimiterService,
    metrics: RealtimeMetricsService,
    ticketConsumer: RealtimeTicketConsumerPort,
    connections = new RealtimeConnectionRegistry(),
  ) {
    super(connectionLimiter, metrics, ticketConsumer, connections);
  }
}
registerRealtimeNamespace({ namespace: '/test', gateway: TestGateway });
class SyntheticAdmittingGateway extends RealtimeGatewayBase {
  constructor(
    connectionLimiter: RealtimeConnectionLimiterService,
    metrics: RealtimeMetricsService,
    ticketConsumer: RealtimeTicketConsumerPort,
  ) {
    super(connectionLimiter, metrics, ticketConsumer, new RealtimeConnectionRegistry());
  }
}
registerRealtimeNamespace({
  namespace: '/test-synthetic',
  gateway: SyntheticAdmittingGateway,
  allowSyntheticAccount: true,
});
// The registry is keyed by the exact class, so a subclass outside the registration API has no label.
class UnregisteredGateway extends TestGateway {}

describe('RealtimeGatewayBase', () => {
  const authUser = {
    id: 'user-1',
    sessionId: 'session-1',
    accountKind: 'member' as const,
  };
  const ticketConsumer = {
    consumeTicket: vi.fn(),
  };
  const connectionLimiter = {
    resolveRequestIp: vi.fn(),
    consumeConnectIp: vi.fn(),
    consumeConnectUser: vi.fn(),
    tryRegisterUserSocket: vi.fn(),
    unregisterUserSocket: vi.fn(),
  };
  let metrics: RealtimeMetricsService;
  let gateway: TestGateway;

  beforeEach(() => {
    vi.clearAllMocks();
    connectionLimiter.consumeConnectIp.mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
      scope: 'realtime:connect:ip',
    });
    connectionLimiter.consumeConnectUser.mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
      scope: 'realtime:connect:user',
    });
    connectionLimiter.tryRegisterUserSocket.mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
      scope: 'realtime:connect:concurrent-user',
    });
    connectionLimiter.resolveRequestIp.mockReturnValue('203.0.113.10');
    metrics = new RealtimeMetricsService();
    gateway = new TestGateway(connectionLimiter as never, metrics, ticketConsumer);
  });

  it('직접 주입한 duplicate disconnect는 다른 counted socket의 gauge를 감소시키지 않는다', async () => {
    const a = { ...createSocket('ticket-a'), id: 'socket-a' };
    const b = { ...createSocket('ticket-b'), id: 'socket-b' };
    ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser).mockResolvedValueOnce(authUser);
    await gateway.handleConnection(a as never);
    await gateway.handleConnection(b as never);
    expect(metrics.snapshot()).toMatchObject({ connectedSockets: 2, totalConnections: 2 });
    gateway.handleDisconnect(a as never);
    expect(metrics.snapshot().connectedSockets).toBe(1);
    gateway.handleDisconnect(a as never);
    expect(metrics.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 2 });
    expect(connectionLimiter.unregisterUserSocket).toHaveBeenCalledTimes(1);
    gateway.handleDisconnect(b as never);
    gateway.handleDisconnect(b as never);
    expect(metrics.snapshot()).toMatchObject({ connectedSockets: 0, totalConnections: 2 });
    expect(connectionLimiter.unregisterUserSocket).toHaveBeenCalledTimes(2);
  });

  it.each(['auth', 'ip', 'user', 'concurrent'] as const)(
    '%s rejected socket의 직접 주입 disconnect는 counted B를 감소시키지 않는다',
    async (rejectedAt) => {
      const b = { ...createSocket('ticket-b'), id: 'socket-b' };
      const a = { ...createSocket('ticket-a'), id: 'socket-a' };
      ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser);
      await gateway.handleConnection(b as never);
      if (rejectedAt === 'auth') ticketConsumer.consumeTicket.mockResolvedValueOnce(null);
      else if (rejectedAt !== 'ip') ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser);
      const rejected = { allowed: false, retryAfterSeconds: 1 };
      if (rejectedAt === 'ip')
        connectionLimiter.consumeConnectIp.mockReturnValueOnce({
          ...rejected,
          scope: 'realtime:connect:ip',
        });
      if (rejectedAt === 'user')
        connectionLimiter.consumeConnectUser.mockReturnValueOnce({
          ...rejected,
          scope: 'realtime:connect:user',
        });
      if (rejectedAt === 'concurrent')
        connectionLimiter.tryRegisterUserSocket.mockReturnValueOnce({
          ...rejected,
          scope: 'realtime:connect:concurrent-user',
        });
      await gateway.handleConnection(a as never);
      expect(a.disconnect).toHaveBeenCalledWith(true);
      expect(a.join).not.toHaveBeenCalled();
      expect(a.data.registeredRealtimeUserId).toBeUndefined();
      // This direct call is defensive ordering evidence, not framework reachability evidence.
      gateway.handleDisconnect(a as never);
      gateway.handleDisconnect(a as never);
      expect(metrics.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 1 });
      expect(connectionLimiter.unregisterUserSocket).not.toHaveBeenCalled();
      gateway.handleDisconnect(b as never);
      expect(metrics.snapshot().connectedSockets).toBe(0);
    },
  );

  it.each(['undefined', 'unregistered'] as const)(
    '%s callback은 살아 있는 counted socket에 영향을 주지 않는다',
    async (kind) => {
      ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser);
      const b = createSocket('ticket-b');
      await gateway.handleConnection(b as never);
      const client = kind === 'undefined' ? undefined : createSocket(null);
      gateway.handleDisconnect(client as never);
      gateway.handleDisconnect(client as never);
      expect(metrics.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 1 });
      expect(connectionLimiter.unregisterUserSocket).not.toHaveBeenCalled();
      gateway.handleDisconnect(b as never);
      expect(metrics.snapshot().connectedSockets).toBe(0);
    },
  );

  it.each([
    ...(['auth', 'join'] as const).flatMap((point) =>
      (['resolve', 'reject'] as const).map((outcome) => ({ point, outcome })),
    ),
    { point: 'auth', outcome: 'invalid' } as const,
  ])(
    'pending $point / $outcome: disconnect 이후 gauge가 부활하지 않는다',
    async ({ point, outcome }) => {
      ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser);
      const b = { ...createSocket('ticket-b'), id: 'socket-b' };
      const a = { ...createSocket('ticket-a'), id: 'socket-a' };
      await gateway.handleConnection(b as never);
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      let entered!: () => void;
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const error = new Error('pending connection failed');
      const wait = async () => {
        entered();
        await pending;
        if (outcome === 'reject') throw error;
      };
      if (point === 'auth') {
        ticketConsumer.consumeTicket.mockImplementationOnce(async () => {
          await wait();
          return outcome === 'invalid' ? null : authUser;
        });
      } else {
        ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser);
        vi.mocked(a.join).mockImplementationOnce(wait);
      }
      const settled = gateway.handleConnection(a as never).then(
        () => null,
        (reason: unknown) => reason,
      );
      try {
        await started;
        expect(a.data.registeredRealtimeUserId).toBe(point === 'join' ? authUser.id : undefined);
        gateway.handleDisconnect(a as never);
        const duringDisconnect = metrics.snapshot();
        release();
        // A failed ticket consumption refuses the socket (the hook is not awaited by Nest); a failed join propagates.
        expect(await settled).toBe(outcome === 'reject' && point === 'join' ? error : null);
        if (outcome === 'reject' && point === 'auth') {
          expect(metrics.snapshot().authFailures).toEqual({ ticket_unavailable: 1 });
          expect(a.emit).toHaveBeenCalledWith(REALTIME_ERROR_EVENT, {
            code: 'REALTIME_UNAUTHENTICATED',
          });
          expect(a.disconnect).toHaveBeenCalledWith(true);
        }
        if (outcome === 'invalid') {
          expect(metrics.snapshot().authFailures).toEqual({ ticket_invalid: 1 });
          expect(a.emit).toHaveBeenCalledWith(REALTIME_ERROR_EVENT, {
            code: 'REALTIME_UNAUTHENTICATED',
          });
          expect(a.disconnect).toHaveBeenCalledWith(true);
        }
        // A recorded disconnect is terminal: successful late auth must not admit a dead socket.
        expect.soft(a.data.registeredRealtimeUserId).toBeUndefined();
        expect
          .soft(connectionLimiter.consumeConnectUser)
          .toHaveBeenCalledTimes(point === 'join' ? 2 : 1);
        expect
          .soft(connectionLimiter.tryRegisterUserSocket)
          .toHaveBeenCalledTimes(point === 'join' ? 2 : 1);
        expect
          .soft(connectionLimiter.unregisterUserSocket)
          .toHaveBeenCalledTimes(point === 'join' ? 1 : 0);
        if (point === 'auth') expect.soft(a.join).not.toHaveBeenCalled();
        expect.soft(duringDisconnect).toMatchObject({ connectedSockets: 1, totalConnections: 1 });
        expect(metrics.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 1 });
        gateway.handleDisconnect(a as never);
        expect(metrics.snapshot().connectedSockets).toBe(1);
        gateway.handleDisconnect(b as never);
        expect(metrics.snapshot()).toMatchObject({ connectedSockets: 0, totalConnections: 1 });
      } finally {
        release();
        await settled;
      }
    },
  );

  it('일반 두 connect/disconnect의 gauge와 누적 counter는 균형을 유지한다', async () => {
    ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser).mockResolvedValueOnce(authUser);
    const a = { ...createSocket('ticket-a'), id: 'socket-a' };
    const b = { ...createSocket('ticket-b'), id: 'socket-b' };
    await gateway.handleConnection(a as never);
    await gateway.handleConnection(b as never);
    gateway.handleDisconnect(a as never);
    expect(metrics.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 2 });
    gateway.handleDisconnect(b as never);
    expect(metrics.snapshot()).toMatchObject({ connectedSockets: 0, totalConnections: 2 });
  });

  it.each(['setGauge', 'incrementCounter'] as const)(
    '%s bridge 실패에도 gateway connection bookkeeping은 유지된다',
    async (method) => {
      const bridge = { setGauge: vi.fn(), incrementCounter: vi.fn(), observeHistogram: vi.fn() };
      bridge[method].mockImplementation(() => {
        throw new Error('metric rejected');
      });
      metrics = new RealtimeMetricsService(bridge);
      gateway = new TestGateway(connectionLimiter as never, metrics, ticketConsumer);
      ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser).mockResolvedValueOnce(authUser);
      const a = { ...createSocket('ticket-a'), id: 'socket-a' };
      const b = { ...createSocket('ticket-b'), id: 'socket-b' };
      await gateway.handleConnection(a as never);
      await gateway.handleConnection(b as never);
      expect(metrics.snapshot()).toMatchObject({ connectedSockets: 2, totalConnections: 2 });
      gateway.handleDisconnect(a as never);
      expect(metrics.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 2 });
      gateway.handleDisconnect(a as never);
      expect(metrics.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 2 });
      gateway.handleDisconnect(b as never);
      expect(metrics.snapshot()).toMatchObject({ connectedSockets: 0, totalConnections: 2 });
      expect(connectionLimiter.unregisterUserSocket).toHaveBeenCalledTimes(2);
    },
  );

  it('valid ticket connection은 user room에 join하고 metrics를 증가시킨다', async () => {
    ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser);
    const socket = createSocket('ticket-1');

    await gateway.handleConnection(socket as never);

    expect(connectionLimiter.resolveRequestIp).toHaveBeenCalledWith({
      headers: socket.handshake.headers,
      peerAddress: socket.conn.remoteAddress,
    });
    expect(connectionLimiter.consumeConnectIp).toHaveBeenCalledWith({ ip: '203.0.113.10' });
    expect(ticketConsumer.consumeTicket).toHaveBeenCalledWith('ticket-1');
    expect(connectionLimiter.consumeConnectUser).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(connectionLimiter.tryRegisterUserSocket).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(socket.data.authUser).toBe(authUser);
    expect(socket.data.registeredRealtimeUserId).toBe('user-1');
    expect(socket.join).toHaveBeenCalledWith('user:user-1');
    expect(metrics.snapshot().connectedSockets).toBe(1);

    gateway.handleDisconnect(socket as never);
    expect(connectionLimiter.unregisterUserSocket).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(metrics.snapshot().connectedSockets).toBe(0);
  });

  it('user room에 들어간 연결만 session id로 등록하고 끊기면 뺀다', async () => {
    const connections = new RealtimeConnectionRegistry();
    gateway = new TestGateway(connectionLimiter as never, metrics, ticketConsumer, connections);
    const refused = createSocket('expired-ticket');
    ticketConsumer.consumeTicket.mockResolvedValueOnce(null).mockResolvedValueOnce(authUser);
    await gateway.handleConnection(refused as never);
    expect(connections.allSessions()).toEqual([]);

    const socket = createSocket('ticket-1');
    vi.mocked(socket.join).mockImplementationOnce(() => {
      expect(connections.allSessions()).toEqual([]);
      return Promise.resolve();
    });
    await gateway.handleConnection(socket as never);
    expect(connections.sessionsOfUsers(['user-1'])).toEqual([
      { sessionId: 'session-1', userId: 'user-1', sockets: new Set([socket]) },
    ]);

    gateway.handleDisconnect(socket as never);
    expect(connections.allSessions()).toEqual([]);
  });

  it('gateway connection은 HTTP global throttler에 의존하지 않고 자체 IP limiter를 ticket consume 전에 호출한다', async () => {
    connectionLimiter.consumeConnectIp.mockReturnValueOnce({
      allowed: false,
      retryAfterSeconds: 12,
      scope: 'realtime:connect:ip',
    });
    const socket = createSocket('ticket-1');

    await gateway.handleConnection(socket as never);

    expect(ticketConsumer.consumeTicket).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith(REALTIME_ERROR_EVENT, {
      code: 'REALTIME_RATE_LIMITED',
      retryAfterSeconds: 12,
    });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(socket.join).not.toHaveBeenCalled();
    expect(metrics.snapshot().rateLimitRejections).toMatchObject({
      'realtime:connect:ip': 1,
    });
  });

  it('ticket consume 후 user limiter 초과 시 user room에 join하지 않는다', async () => {
    ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser);
    connectionLimiter.consumeConnectUser.mockReturnValueOnce({
      allowed: false,
      retryAfterSeconds: 8,
      scope: 'realtime:connect:user',
    });
    const socket = createSocket('ticket-1');

    await gateway.handleConnection(socket as never);

    expect(connectionLimiter.consumeConnectUser).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(connectionLimiter.tryRegisterUserSocket).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith(REALTIME_ERROR_EVENT, {
      code: 'REALTIME_RATE_LIMITED',
      retryAfterSeconds: 8,
    });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('invalid/expired ticket connection은 error를 emit하고 disconnect한다', async () => {
    ticketConsumer.consumeTicket.mockResolvedValueOnce(null);
    const socket = createSocket('expired-ticket');

    await gateway.handleConnection(socket as never);

    expect(socket.emit).toHaveBeenCalledWith(REALTIME_ERROR_EVENT, {
      code: 'REALTIME_UNAUTHENTICATED',
    });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(socket.join).not.toHaveBeenCalled();
    expect(metrics.snapshot().authFailures).toMatchObject({
      ticket_invalid: 1,
    });
  });

  it('URL query ticket은 access log 노출 위험 때문에 connection 인증에 사용하지 않는다', async () => {
    const socket = createQueryTicketSocket('query-ticket');

    await gateway.handleConnection(socket as never);

    expect(ticketConsumer.consumeTicket).toHaveBeenCalledWith(null);
    expect(socket.emit).toHaveBeenCalledWith(REALTIME_ERROR_EVENT, {
      code: 'REALTIME_UNAUTHENTICATED',
    });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('연결 거부 metric은 등록한 namespace label을 단다', async () => {
    const bridge = { setGauge: vi.fn(), incrementCounter: vi.fn(), observeHistogram: vi.fn() };
    metrics = new RealtimeMetricsService(bridge);
    gateway = new TestGateway(connectionLimiter as never, metrics, ticketConsumer);
    ticketConsumer.consumeTicket.mockResolvedValueOnce(null);
    connectionLimiter.consumeConnectUser.mockReturnValueOnce({
      allowed: false,
      retryAfterSeconds: 3,
      scope: 'realtime:connect:user',
    });

    await gateway.handleConnection(createSocket('expired-ticket') as never);
    ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser);
    await gateway.handleConnection(createSocket('ticket-1') as never);

    expect(bridge.incrementCounter.mock.calls).toEqual([
      [
        {
          name: 'api_realtime_rejections_total',
          labels: { namespace: '/test', reason: 'ticket_invalid', scope: 'auth' },
        },
      ],
      [
        {
          name: 'api_realtime_rejections_total',
          labels: { namespace: '/test', reason: 'rate_limit', scope: 'realtime:connect:user' },
        },
      ],
    ]);
  });
  it.each([
    ['invalid ticket', 'ticket'],
    ['connection IP rate', 'ip'],
  ] as const)(
    'a gateway outside the registration API still closes a socket rejected for %s before the label error',
    async (_name, reason) => {
      const unregistered = new UnregisteredGateway(
        connectionLimiter as never,
        metrics,
        ticketConsumer,
      );
      if (reason === 'ticket') ticketConsumer.consumeTicket.mockResolvedValueOnce(null);
      if (reason === 'ip')
        connectionLimiter.consumeConnectIp.mockReturnValueOnce({
          allowed: false,
          retryAfterSeconds: 3,
          scope: 'realtime:connect:ip',
        });
      const socket = createSocket('ticket-1');

      await expect(unregistered.handleConnection(socket as never)).rejects.toThrow(
        'gateway is not registered with registerRealtimeNamespace',
      );

      expect(socket.emit).toHaveBeenCalledWith(REALTIME_ERROR_EVENT, expect.any(Object));
      expect(socket.disconnect).toHaveBeenCalledWith(true);
      expect(socket.join).not.toHaveBeenCalled();
      expect(socket.data.authUser).toBeUndefined();
    },
  );

  it('a namespace registered without the synthetic opt-in refuses a synthetic account after the ticket is consumed', async () => {
    const bridge = { setGauge: vi.fn(), incrementCounter: vi.fn(), observeHistogram: vi.fn() };
    metrics = new RealtimeMetricsService(bridge);
    gateway = new TestGateway(connectionLimiter as never, metrics, ticketConsumer);
    ticketConsumer.consumeTicket.mockResolvedValueOnce({ ...authUser, accountKind: 'synthetic' });
    const socket = createSocket('ticket-1');

    await gateway.handleConnection(socket as never);

    expect(ticketConsumer.consumeTicket).toHaveBeenCalledExactlyOnceWith('ticket-1');
    expect(socket.emit).toHaveBeenCalledWith(REALTIME_ERROR_EVENT, {
      code: 'REALTIME_UNAUTHENTICATED',
    });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(socket.join).not.toHaveBeenCalled();
    expect(socket.data.authUser).toBeUndefined();
    expect(connectionLimiter.consumeConnectUser).not.toHaveBeenCalled();
    expect(connectionLimiter.tryRegisterUserSocket).not.toHaveBeenCalled();
    expect(metrics.snapshot()).toMatchObject({ connectedSockets: 0, totalConnections: 0 });
    expect(bridge.incrementCounter.mock.calls).toEqual([
      [
        {
          name: 'api_realtime_rejections_total',
          labels: { namespace: '/test', reason: 'synthetic_account', scope: 'auth' },
        },
      ],
    ]);
  });

  it('a namespace registered with the synthetic opt-in admits a synthetic account like a member', async () => {
    const admitting = new SyntheticAdmittingGateway(
      connectionLimiter as never,
      metrics,
      ticketConsumer,
    );
    const syntheticUser = { ...authUser, id: 'synthetic-1', accountKind: 'synthetic' as const };
    ticketConsumer.consumeTicket.mockResolvedValueOnce(syntheticUser);
    const socket = createSocket('ticket-1');

    await admitting.handleConnection(socket as never);

    expect(socket.emit).not.toHaveBeenCalled();
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(socket.join).toHaveBeenCalledWith('user:synthetic-1');
    expect(socket.data.authUser).toBe(syntheticUser);
    expect(metrics.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 1 });
  });

  it('a member account connects to a namespace without the synthetic opt-in', async () => {
    ticketConsumer.consumeTicket.mockResolvedValueOnce(authUser);
    const socket = createSocket('ticket-1');

    await gateway.handleConnection(socket as never);

    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(socket.data.authUser).toBe(authUser);
  });
});
