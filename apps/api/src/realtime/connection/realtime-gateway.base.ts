import type { OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { realtimeNamespaceOf } from '../namespaces/realtime-namespace-registry.js';
import type { RealtimeMetricsService } from '../observability/realtime.metrics.js';
import {
  REALTIME_ERROR_EVENT_NAME,
  REALTIME_RATE_LIMITED_CODE,
  REALTIME_UNAUTHENTICATED_CODE,
  realtimeUserRoom,
} from '../realtime.constants.js';
import type {
  RealtimeConnectionLimiterService,
  RealtimeConnectionRateLimitResult,
} from './realtime-connection-limiter.service.js';
import type {
  RealtimeConnectionUser,
  RealtimeTicketConsumerPort,
} from './realtime-ticket-consumer.port.js';

export type RealtimeSocketData = {
  authUser?: RealtimeConnectionUser;
  registeredRealtimeUserId?: string;
  realtimeDisconnected?: boolean;
  realtimeConnectionCounted?: boolean;
};

export type RealtimeSocket<TData extends object = object> = Omit<Socket, 'data'> & {
  data: RealtimeSocketData & TData;
};

/**
 * Platform connection admission for a namespace gateway. Order: connection IP rate →
 * ticket consumption → user rate → concurrent sockets per user (all namespaces) →
 * `user:<id>` room → connection gauge. Rejections emit `realtime.error` and disconnect.
 * A namespace gateway extends this class and implements only the post-connection hook.
 */
export abstract class RealtimeGatewayBase implements OnGatewayConnection, OnGatewayDisconnect {
  protected constructor(
    protected readonly connectionLimiter: RealtimeConnectionLimiterService,
    protected readonly realtimeMetrics: RealtimeMetricsService,
    private readonly ticketConsumer: RealtimeTicketConsumerPort,
  ) {}

  /** Runs after the socket joined its user room and was counted. */
  protected onRealtimeConnected?(
    client: RealtimeSocket,
    user: RealtimeConnectionUser,
  ): void | Promise<void>;

  async handleConnection(client: RealtimeSocket) {
    const ipRateLimit = this.connectionLimiter.consumeConnectIp({
      ip: this.connectionLimiter.resolveRequestIp({
        headers: client.handshake.headers,
        peerAddress: client.conn.remoteAddress,
      }),
    });
    if (!ipRateLimit.allowed) {
      this.disconnectConnectionRateLimited(client, ipRateLimit);
      return;
    }

    const consumed = await this.ticketConsumer.consumeTicket(extractTicket(client));
    if (!consumed) {
      // Close first: the metric label lookup throws for a gateway outside the registration API,
      // and that must not leave a rejected socket open.
      client.emit(REALTIME_ERROR_EVENT_NAME, { code: REALTIME_UNAUTHENTICATED_CODE });
      client.disconnect(true);
      this.realtimeMetrics.recordConnectionAuthFailure(this.namespaceLabel(), 'ticket_invalid');
      return;
    }
    if (client.data.realtimeDisconnected) return;
    const authUser: RealtimeConnectionUser = consumed;

    const userRateLimit = this.connectionLimiter.consumeConnectUser({ userId: authUser.id });
    if (!userRateLimit.allowed) {
      this.disconnectConnectionRateLimited(client, userRateLimit);
      return;
    }

    const concurrentRateLimit = this.connectionLimiter.tryRegisterUserSocket({
      userId: authUser.id,
    });
    if (!concurrentRateLimit.allowed) {
      this.disconnectConnectionRateLimited(client, concurrentRateLimit);
      return;
    }

    client.data.authUser = authUser;
    client.data.registeredRealtimeUserId = authUser.id;
    await Promise.resolve(client.join(realtimeUserRoom(authUser.id)));
    if (client.data.realtimeDisconnected) return;
    client.data.realtimeConnectionCounted = true;
    this.realtimeMetrics.recordSocketConnected();
    await this.onRealtimeConnected?.(client, authUser);
  }

  handleDisconnect(client?: RealtimeSocket) {
    if (!client) return;
    client.data.realtimeDisconnected = true;
    const registeredUserId = client.data.registeredRealtimeUserId;
    if (registeredUserId) {
      this.connectionLimiter.unregisterUserSocket({ userId: registeredUserId });
      delete client.data.registeredRealtimeUserId;
    }

    if (client.data.realtimeConnectionCounted) {
      delete client.data.realtimeConnectionCounted;
      this.realtimeMetrics.recordSocketDisconnected();
    }
  }

  private disconnectConnectionRateLimited(
    client: Pick<Socket, 'disconnect' | 'emit'>,
    rateLimit: RealtimeConnectionRateLimitResult,
  ) {
    client.emit(REALTIME_ERROR_EVENT_NAME, {
      code: REALTIME_RATE_LIMITED_CODE,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
    });
    client.disconnect(true);
    this.realtimeMetrics.recordConnectionRateLimitRejection(this.namespaceLabel(), rateLimit.scope);
  }

  private namespaceLabel() {
    return realtimeNamespaceOf(this.constructor);
  }
}

function extractTicket(client: Pick<Socket, 'handshake'>): string | null {
  const auth = client.handshake.auth as { ticket?: unknown } | undefined;
  const authTicket = auth?.ticket;
  if (typeof authTicket === 'string' && authTicket.trim().length > 0) {
    return authTicket;
  }

  return null;
}
