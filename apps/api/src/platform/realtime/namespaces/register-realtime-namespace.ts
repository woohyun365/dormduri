import type { Provider, Type } from '@nestjs/common';
import { WebSocketGateway } from '@nestjs/websockets';
import type { RealtimeGatewayBase } from '../connection/realtime-gateway.base.js';
import { bindRealtimeNamespace } from './realtime-namespace-registry.js';

export type RealtimeNamespaceRegistration = {
  /** Socket.IO namespace, for example `/chat`. */
  namespace: `/${string}`;
  gateway: Type<RealtimeGatewayBase>;
  /**
   * Lets a synthetic account (CD smoke, cron, Owner check) connect, like the route mark `AllowSyntheticAccount`
   * (D-RT15, AC-R19). Default refused: the connection is closed with `REALTIME_UNAUTHENTICATED` after the ticket.
   */
  allowSyntheticAccount?: boolean;
};

/**
 * Attaches the namespace to a gateway that extends the platform connection base and returns the providers the
 * registering domain module adds. The domain module also imports RealtimeModule, and AuthModule for the ticket
 * consumer port it exports.
 */
export function registerRealtimeNamespace(registration: RealtimeNamespaceRegistration): Provider[] {
  bindRealtimeNamespace(registration.gateway, {
    namespace: registration.namespace,
    allowSyntheticAccount: registration.allowSyntheticAccount ?? false,
  });
  WebSocketGateway({ namespace: registration.namespace })(registration.gateway);
  return [registration.gateway];
}
