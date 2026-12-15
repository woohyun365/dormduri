import type { Provider, Type } from '@nestjs/common';
import { WebSocketGateway } from '@nestjs/websockets';
import type { RealtimeGatewayBase } from '../connection/realtime-gateway.base.js';
import {
  REALTIME_TICKET_CONSUMER_PORT,
  type RealtimeTicketConsumerPort,
} from '../connection/realtime-ticket-consumer.port.js';
import { bindRealtimeNamespace } from './realtime-namespace-registry.js';

export type RealtimeNamespaceRegistration = {
  /** Socket.IO namespace, for example `/chat`. */
  namespace: `/${string}`;
  gateway: Type<RealtimeGatewayBase>;
  /** Provider in the registering module that consumes connection tickets for this namespace. */
  ticketConsumer?: Type<RealtimeTicketConsumerPort>;
};

/**
 * Attaches the namespace to a gateway that extends the platform connection base and returns the
 * providers the registering domain module adds. The domain module also imports RealtimeModule.
 */
export function registerRealtimeNamespace(registration: RealtimeNamespaceRegistration): Provider[] {
  bindRealtimeNamespace(registration.gateway, registration.namespace);
  WebSocketGateway({ namespace: registration.namespace })(registration.gateway);

  const providers: Provider[] = [registration.gateway];
  if (registration.ticketConsumer) {
    providers.push({
      provide: REALTIME_TICKET_CONSUMER_PORT,
      useExisting: registration.ticketConsumer,
    });
  }
  return providers;
}
