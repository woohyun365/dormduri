import { Inject } from '@nestjs/common';
import type { OnGatewayInit } from '@nestjs/websockets';
import type { Namespace } from 'socket.io';
import { RealtimeConnectionLimiterService } from '#platform/realtime/connection/realtime-connection-limiter.service.js';
import { RealtimeGatewayBase } from '#platform/realtime/connection/realtime-gateway.base.js';
import {
  REALTIME_TICKET_CONSUMER_PORT,
  type RealtimeTicketConsumerPort,
} from '#platform/realtime/connection/realtime-ticket-consumer.port.js';
import { RealtimeConnectionRegistry } from '#platform/realtime/lifetime/realtime-connection-registry.service.js';
import { RealtimeMetricsService } from '#platform/realtime/observability/realtime.metrics.js';
import { NotificationRealtimePublisher } from './notification-realtime-publisher.js';

/**
 * `/notifications` namespace: server to client only. The platform base admits the connection and joins the user room;
 * this gateway binds the outbox publisher. The namespace is attached by `registerRealtimeNamespace` in notifications
 * composition.
 */
export class NotificationRealtimeGateway
  extends RealtimeGatewayBase
  implements OnGatewayInit<Namespace>
{
  constructor(
    connectionLimiter: RealtimeConnectionLimiterService,
    realtimeMetrics: RealtimeMetricsService,
    @Inject(REALTIME_TICKET_CONSUMER_PORT)
    ticketConsumer: RealtimeTicketConsumerPort,
    connections: RealtimeConnectionRegistry,
    private readonly publisher: NotificationRealtimePublisher,
  ) {
    super(connectionLimiter, realtimeMetrics, ticketConsumer, connections);
  }

  afterInit(server: Namespace) {
    this.publisher.bindServer(server);
  }
}
