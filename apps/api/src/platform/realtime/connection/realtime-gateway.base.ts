import { Logger } from '@nestjs/common';
import type { OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { REALTIME_ERROR_EVENT, realtimeErrorCodeSchema } from '@repo/shared/realtime';
import { errorType } from '../../observability/logging/error-type.js';
import {
  realtimeNamespaceAllowsSyntheticAccount,
  realtimeNamespaceOf,
} from '../namespaces/realtime-namespace-registry.js';
import type { RealtimeMetricsService } from '../observability/realtime.metrics.js';
import { realtimeUserRoom } from '../realtime.constants.js';
import type { RealtimeConnectionRegistry } from '../lifetime/realtime-connection-registry.service.js';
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
 * ticket consumption → account kind (a synthetic account only where the namespace admits it) → user rate →
 * concurrent sockets per user (all namespaces) → `user:<id>` room → connection gauge → connection registry,
 * whose observer closes the connection when its session ends. Rejections emit
 * `realtime.error` (the shared contract event) and disconnect.
 * A namespace gateway extends this class and implements only the post-connection hook.
 */
export abstract class RealtimeGatewayBase implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly realtimeLogger = new Logger('RealtimeGateway');

  protected constructor(
    protected readonly connectionLimiter: RealtimeConnectionLimiterService,
    protected readonly realtimeMetrics: RealtimeMetricsService,
    private readonly ticketConsumer: RealtimeTicketConsumerPort,
    private readonly connections: RealtimeConnectionRegistry,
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

    let consumed: RealtimeConnectionUser | null;
    try {
      consumed = await this.ticketConsumer.consumeTicket(extractTicket(client));
    } catch (error) {
      // Nest does not await this hook, so a rejection here would end the process. A consumer that fails (its database
      // is unavailable) refuses only this socket; the client takes a new ticket and connects again.
      this.disconnectUnauthenticated(client);
      this.realtimeMetrics.recordConnectionAuthFailure(this.namespaceLabel(), 'ticket_unavailable');
      this.realtimeLogger.warn(
        `[RealtimeGateway] ticket consumption failed errorType=${errorType(error)}`,
      );
      return;
    }
    if (!consumed) {
      // Close first: the metric label lookup throws for a gateway outside the registration API,
      // and that must not leave a rejected socket open.
      this.disconnectUnauthenticated(client);
      this.realtimeMetrics.recordConnectionAuthFailure(this.namespaceLabel(), 'ticket_invalid');
      return;
    }
    if (client.data.realtimeDisconnected) return;
    const authUser: RealtimeConnectionUser = consumed;

    if (authUser.accountKind === 'synthetic' && !this.admitsSyntheticAccount(client)) {
      this.realtimeMetrics.recordConnectionAuthFailure(this.namespaceLabel(), 'synthetic_account');
      return;
    }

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
    this.connections.register(client, authUser);
    await this.onRealtimeConnected?.(client, authUser);
  }

  handleDisconnect(client?: RealtimeSocket) {
    if (!client) return;
    client.data.realtimeDisconnected = true;
    this.connections.unregister(client);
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

  /**
   * The ticket was valid but the namespace refuses synthetic accounts (D-RT15). The client sees the same code as an
   * invalid ticket; synthetic clients connect only to namespaces that admit them, so they never loop on it. A
   * namespace outside the registration API is refused too (the lookup throws), after the socket is closed.
   */
  private admitsSyntheticAccount(client: RealtimeSocket): boolean {
    let admits = false;
    try {
      admits = realtimeNamespaceAllowsSyntheticAccount(this.constructor);
    } finally {
      if (!admits) this.disconnectUnauthenticated(client);
    }
    return admits;
  }

  private disconnectUnauthenticated(client: Pick<Socket, 'disconnect' | 'emit'>) {
    client.emit(REALTIME_ERROR_EVENT, {
      code: realtimeErrorCodeSchema.enum.REALTIME_UNAUTHENTICATED,
    });
    client.disconnect(true);
  }

  private disconnectConnectionRateLimited(
    client: Pick<Socket, 'disconnect' | 'emit'>,
    rateLimit: RealtimeConnectionRateLimitResult,
  ) {
    client.emit(REALTIME_ERROR_EVENT, {
      code: realtimeErrorCodeSchema.enum.REALTIME_RATE_LIMITED,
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
