import { Inject } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { RealtimeConnectionLimiterService } from '#platform/realtime/connection/realtime-connection-limiter.service.js';
import {
  RealtimeGatewayBase,
  type RealtimeSocket,
} from '#platform/realtime/connection/realtime-gateway.base.js';
import {
  REALTIME_TICKET_CONSUMER_PORT,
  type RealtimeTicketConsumerPort,
} from '#platform/realtime/connection/realtime-ticket-consumer.port.js';
import { RealtimeConnectionRegistry } from '#platform/realtime/lifetime/realtime-connection-registry.service.js';
import { RealtimeMetricsService } from '#platform/realtime/observability/realtime.metrics.js';
import {
  CHAT_REALTIME_ERROR_EVENT_NAME,
  CHAT_REALTIME_THREAD_SUBSCRIBE_EVENT,
  CHAT_REALTIME_THREAD_UNSUBSCRIBE_EVENT,
  chatRealtimeThreadRoom,
} from './chat-realtime.constants.js';
import { ChatRealtimeAuthService } from './chat-realtime-auth.service.js';
import { ChatRealtimeMetricsService } from './chat-realtime.metrics.js';
import { ChatRealtimePublisher } from './chat-realtime-publisher.js';
import {
  ChatRealtimeRateLimiterService,
  type ChatRealtimeRateLimitResult,
} from './chat-realtime-rate-limiter.service.js';

type ChatRealtimeSocket = RealtimeSocket;

/**
 * `/chat` namespace. Connection admission (ticket, rate limits, user room, gauge) is the
 * platform base; this gateway owns thread subscriptions and binds the outbox publisher.
 * The namespace is attached by `registerRealtimeNamespace` in chat composition.
 */
export class ChatRealtimeGateway extends RealtimeGatewayBase implements OnGatewayInit<Server> {
  @WebSocketServer()
  private server!: Server;

  constructor(
    connectionLimiter: RealtimeConnectionLimiterService,
    realtimeMetrics: RealtimeMetricsService,
    @Inject(REALTIME_TICKET_CONSUMER_PORT)
    ticketConsumer: RealtimeTicketConsumerPort,
    connections: RealtimeConnectionRegistry,
    private readonly authService: ChatRealtimeAuthService,
    private readonly publisher: ChatRealtimePublisher,
    private readonly metrics: ChatRealtimeMetricsService,
    private readonly rateLimiter: ChatRealtimeRateLimiterService,
  ) {
    super(connectionLimiter, realtimeMetrics, ticketConsumer, connections);
  }

  afterInit(server: Server) {
    this.publisher.bindServer(server);
  }

  @SubscribeMessage(CHAT_REALTIME_THREAD_SUBSCRIBE_EVENT)
  async subscribeThread(
    @ConnectedSocket() client: ChatRealtimeSocket,
    @MessageBody() payload: unknown,
  ) {
    const authUser = client.data.authUser;
    const threadId = parseThreadSubscribePayload(payload);

    if (!authUser || !threadId) {
      const rateLimit = this.rateLimiter.consumeThreadSubscription({
        socketId: resolveSocketId(client),
        failed: true,
      });
      if (!rateLimit.allowed) {
        this.disconnectRateLimited(client, rateLimit);
        return {
          ok: false,
          reason: 'RATE_LIMITED',
        };
      }

      this.metrics.recordSubscribeRejection('INVALID_REQUEST');
      return {
        ok: false,
        reason: 'INVALID_REQUEST',
      };
    }

    const allowed = await this.authService.canSubscribeThread(authUser, threadId);
    if (!allowed) {
      const rateLimit = this.rateLimiter.consumeThreadSubscription({
        socketId: resolveSocketId(client),
        failed: true,
      });
      if (!rateLimit.allowed) {
        this.disconnectRateLimited(client, rateLimit);
        return {
          ok: false,
          reason: 'RATE_LIMITED',
        };
      }

      this.metrics.recordSubscribeRejection('UNAUTHORIZED_THREAD');
      return {
        ok: false,
        reason: 'UNAUTHORIZED_THREAD',
      };
    }

    const rateLimit = this.rateLimiter.consumeThreadSubscription({
      socketId: resolveSocketId(client),
    });
    if (!rateLimit.allowed) {
      this.disconnectRateLimited(client, rateLimit);
      return {
        ok: false,
        reason: 'RATE_LIMITED',
      };
    }

    await Promise.resolve(client.join(chatRealtimeThreadRoom(threadId)));
    return {
      ok: true,
      threadId,
    };
  }

  @SubscribeMessage(CHAT_REALTIME_THREAD_UNSUBSCRIBE_EVENT)
  async unsubscribeThread(
    @ConnectedSocket() client: ChatRealtimeSocket,
    @MessageBody() payload: unknown,
  ) {
    const authUser = client.data.authUser;
    const threadId = parseThreadSubscribePayload(payload);

    if (!authUser || !threadId) {
      const rateLimit = this.rateLimiter.consumeThreadSubscription({
        socketId: resolveSocketId(client),
        failed: true,
      });
      if (!rateLimit.allowed) {
        this.disconnectRateLimited(client, rateLimit);
        return {
          ok: false,
          reason: 'RATE_LIMITED',
        };
      }

      return {
        ok: false,
        reason: 'INVALID_REQUEST',
      };
    }

    const rateLimit = this.rateLimiter.consumeThreadSubscription({
      socketId: resolveSocketId(client),
    });
    if (!rateLimit.allowed) {
      this.disconnectRateLimited(client, rateLimit);
      return {
        ok: false,
        reason: 'RATE_LIMITED',
      };
    }

    await Promise.resolve(client.leave(chatRealtimeThreadRoom(threadId)));
    return {
      ok: true,
      threadId,
    };
  }

  private disconnectRateLimited(
    client: Pick<Socket, 'disconnect' | 'emit'>,
    rateLimit: ChatRealtimeRateLimitResult,
  ) {
    this.metrics.recordRateLimitRejection(rateLimit.scope);
    client.emit(CHAT_REALTIME_ERROR_EVENT_NAME, {
      code: 'CHAT_REALTIME_RATE_LIMITED',
      retryAfterSeconds: rateLimit.retryAfterSeconds,
    });
    client.disconnect(true);
  }
}

function parseThreadSubscribePayload(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }

  const threadId = (payload as { threadId?: unknown }).threadId;
  return typeof threadId === 'string' && threadId.trim().length > 0 ? threadId.trim() : null;
}

function resolveSocketId(client: Pick<Socket, 'id'>): string {
  return client.id || 'unknown';
}
