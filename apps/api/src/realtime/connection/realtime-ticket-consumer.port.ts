export const REALTIME_TICKET_CONSUMER_PORT = Symbol('REALTIME_TICKET_CONSUMER_PORT');

/** The authenticated identity the platform keeps on a socket: only the user id. */
export type RealtimeConnectionUser = { id: string };

/**
 * Consumes a one-time connection ticket. The owner of ticket storage binds it; the platform
 * never imports that owner.
 */
export interface RealtimeTicketConsumerPort {
  consumeTicket(ticket: string | null | undefined): Promise<RealtimeConnectionUser | null>;
}
