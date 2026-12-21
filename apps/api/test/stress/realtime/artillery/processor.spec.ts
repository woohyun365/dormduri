import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

import { REALTIME_ERROR_EVENT } from '@repo/shared/realtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const processor = require('./processor.cjs') as {
  validateRealtimeScenario: (context: TestContext, events: TestEvents, done?: Done) => void;
  setRealtimeTicketRequest: (
    requestParams: TestRequestParams,
    context: TestContext,
    events: TestEvents,
    done?: Done,
  ) => void;
  captureRealtimeTicketResponse: (
    requestParams: TestRequestParams,
    response: TestResponse,
    context: TestContext,
    events: TestEvents,
    done?: Done,
  ) => void;
  emitRealtimeSubscribe: (context: TestContext, events: TestEvents, done?: Done) => void;
  recordRealtimeSubscribeAttempt: (context: TestContext, events: TestEvents, done?: Done) => void;
  recordRealtimeSubscribeAck: (context: TestContext, events: TestEvents, done?: Done) => void;
  emitRealtimeUnsubscribe: (context: TestContext, events: TestEvents, done?: Done) => void;
  holdRealtimeConnection: (context: HoldContext, events: TestEvents, done?: Done) => void;
  buildSafeRealtimeLog: (value: unknown) => unknown;
};

type Done = (error?: Error | null) => void;

interface TestContext {
  vars: Record<string, unknown>;
  sockets?: Record<string, TestSocket>;
}

interface HoldContext {
  vars: Record<string, unknown>;
  sockets: Record<string, HeldSocket | undefined>;
}

class HeldSocket extends EventEmitter {
  connected = true;
}

interface TestRequestParams {
  headers?: Record<string, string>;
}

interface TestResponse {
  statusCode: number;
  body?: unknown;
}

interface TestEvents {
  emit: ReturnType<typeof vi.fn>;
}

interface TestSocket {
  timeout?: (ms: number) => TestSocket;
  emit: ReturnType<typeof vi.fn>;
}

function createEvents(): TestEvents {
  return { emit: vi.fn() };
}

describe('Artillery realtime processor', () => {
  it('actor token artifact row에서 realtimeTicket과 threadId가 없으면 fail-closed한다', () => {
    const done = vi.fn();

    processor.validateRealtimeScenario({ vars: { actorId: 'actor-1' } }, createEvents(), done);

    const error: unknown = done.mock.calls[0]?.[0];
    expect(error).toBeInstanceOf(Error);
    expect(error instanceof Error ? error.message : '').toContain('threadId');
  });

  it('pre-issued realtimeTicket을 handshake auth 변수로 보존한다', () => {
    const context: TestContext = {
      vars: { actorId: 'actor-1', threadId: 'thread-1', realtimeTicket: 'ticket-1' },
    };
    const events = createEvents();

    processor.validateRealtimeScenario(context, events);

    expect(context.vars.threadId).toBe('thread-1');
    expect(context.vars.realtimeTicket).toBe('ticket-1');
    expect(events.emit).toHaveBeenCalledWith('counter', 'stress.realtime.actor_selected', 1);
  });

  it('ticket request에 bearer access token을 주입하되 log-safe helper는 secret을 redaction한다', () => {
    const requestParams: TestRequestParams = {};
    const events = createEvents();

    processor.setRealtimeTicketRequest(
      requestParams,
      { vars: { accessToken: 'access-token-1', threadId: 'thread-1' } },
      events,
    );

    expect(requestParams.headers?.Authorization).toBe('Bearer access-token-1');
    expect(requestParams.headers?.['User-Agent']).toBe('dormduri-artillery-realtime-stress');
    expect(processor.buildSafeRealtimeLog({ accessToken: 'secret', ticket: 'ticket-1' })).toEqual({
      accessToken: '[REDACTED_STRESS_SECRET]',
      ticket: '[REDACTED_STRESS_SECRET]',
    });
  });

  it('ticket response를 context realtimeTicket으로 저장하고 custom metric을 남긴다', () => {
    const context: TestContext = { vars: { accessToken: 'access-token-1', threadId: 'thread-1' } };
    const events = createEvents();

    processor.captureRealtimeTicketResponse(
      {},
      { statusCode: 201, body: JSON.stringify({ ticket: 'ticket-1', expiresInSeconds: 60 }) },
      context,
      events,
    );

    expect(context.vars.realtimeTicket).toBe('ticket-1');
    expect(events.emit).toHaveBeenCalledWith('counter', 'stress.realtime.ticket_issued', 1);
    expect(events.emit).toHaveBeenCalledWith(
      'histogram',
      'stress.realtime.ticket_issue_ms',
      expect.any(Number),
    );
  });

  it('subscribe ack latency metric을 남긴다', () => {
    const context: TestContext = { vars: { subscribeStartedAt: Date.now() - 3 } };
    const events = createEvents();

    processor.recordRealtimeSubscribeAttempt(context, events);
    processor.recordRealtimeSubscribeAck(context, events);

    expect(events.emit).toHaveBeenCalledWith('counter', 'stress.realtime.subscribe_attempt', 1);
    expect(events.emit).toHaveBeenCalledWith('counter', 'stress.realtime.subscribe_ack', 1);
    expect(events.emit).toHaveBeenCalledWith(
      'histogram',
      'stress.realtime.subscribe_ack_ms',
      expect.any(Number),
    );
  });

  it('processor function은 active Socket.IO socket으로 subscribe ack를 직접 검증한다', () => {
    const done = vi.fn();
    const socket: TestSocket = {
      timeout: vi.fn(() => socket),
      emit: vi.fn((_eventName, _payload, callback: (error: null, response: unknown) => void) => {
        callback(null, { ok: true, threadId: 'thread-1' });
      }),
    };
    const context: TestContext = {
      vars: { threadId: 'thread-1' },
      sockets: { '': socket },
    };
    const events = createEvents();

    processor.emitRealtimeSubscribe(context, events, done);

    expect(socket.timeout).toHaveBeenCalledWith(expect.any(Number));
    expect(socket.emit).toHaveBeenCalledWith(
      'chat.thread.subscribe',
      { threadId: 'thread-1' },
      expect.any(Function),
    );
    expect(events.emit).toHaveBeenCalledWith('counter', 'stress.realtime.subscribe_attempt', 1);
    expect(events.emit).toHaveBeenCalledWith('counter', 'stress.realtime.subscribe_ack', 1);
    expect(done).toHaveBeenCalledWith(null);
  });

  it('processor function은 subscribe ack가 ok가 아니면 fail-closed한다', () => {
    const done = vi.fn();
    const socket: TestSocket = {
      emit: vi.fn((_eventName, _payload, callback: (error: null, response: unknown) => void) => {
        callback(null, { ok: false, reason: 'UNAUTHORIZED_THREAD' });
      }),
    };

    processor.emitRealtimeSubscribe(
      { vars: { threadId: 'thread-1' }, sockets: { '': socket } },
      createEvents(),
      done,
    );

    const error: unknown = done.mock.calls[0]?.[0];
    expect(error).toBeInstanceOf(Error);
    expect(error instanceof Error ? error.message : '').toContain('UNAUTHORIZED_THREAD');
  });
});

describe('Artillery realtime connection hold', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function hold(socket?: HeldSocket) {
    const done = vi.fn<Done>();
    const events = createEvents();
    processor.holdRealtimeConnection({ vars: {}, sockets: { '': socket } }, events, done);
    return { done, events, error: () => done.mock.calls[0]?.[0]?.message };
  }

  it('1초 동안 열려 있으면 유지 시간을 남기고 한 번만 끝낸다', () => {
    const socket = new HeldSocket();
    const { done, events } = hold(socket);

    vi.advanceTimersByTime(999);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    // The engine closes the socket after the flow. That close is not a failure.
    socket.emit('disconnect', 'io client disconnect');

    expect(done.mock.calls).toEqual([[null]]);
    expect(events.emit).toHaveBeenCalledWith('counter', 'stress.realtime.connection_held', 1);
    expect(events.emit).toHaveBeenCalledWith('histogram', 'stress.realtime.hold_ms', 1_000);
  });

  it('유지하는 동안 끊기면 실패한다', () => {
    const socket = new HeldSocket();
    const { done, events, error } = hold(socket);

    vi.advanceTimersByTime(500);
    socket.emit('disconnect', 'io server disconnect');
    vi.advanceTimersByTime(1_000);

    expect(done).toHaveBeenCalledTimes(1);
    expect(error()).toContain('disconnected io server disconnect');
    expect(events.emit).toHaveBeenCalledWith('counter', 'stress.realtime.hold_failure', 1);
    expect(events.emit).not.toHaveBeenCalledWith('counter', 'stress.realtime.connection_held', 1);
  });

  it('platform이 연결을 거부하면 그 code로 실패한다', () => {
    const socket = new HeldSocket();
    const { done, error } = hold(socket);

    socket.emit(REALTIME_ERROR_EVENT, { code: 'REALTIME_UNAUTHENTICATED' });
    socket.emit('disconnect', 'io server disconnect');

    expect(done).toHaveBeenCalledTimes(1);
    expect(error()).toContain('refused REALTIME_UNAUTHENTICATED');
  });

  it.each([
    ['이미 끊긴 socket', Object.assign(new HeldSocket(), { connected: false })],
    ['socket 없음', undefined],
  ])('유지를 시작할 때 %s이면 기다리지 않고 실패한다', (_name, socket) => {
    const { done, error } = hold(socket);

    expect(done).toHaveBeenCalledTimes(1);
    expect(error()).toContain('not connected');
  });
});
