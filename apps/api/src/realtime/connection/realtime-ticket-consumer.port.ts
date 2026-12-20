export const REALTIME_TICKET_CONSUMER_PORT = Symbol('REALTIME_TICKET_CONSUMER_PORT');

/** Member or synthetic account (CD smoke, cron, Owner check); a namespace admits synthetic accounts only by opting in. */
export type RealtimeAccountKind = 'member' | 'synthetic';

/** The authenticated identity the platform keeps on a socket: the user, the session the ticket was issued for and the account kind. */
export type RealtimeConnectionUser = {
  id: string;
  sessionId: string;
  accountKind: RealtimeAccountKind;
};

/**
 * Consumes a one-time connection ticket. The owner of ticket storage (auth) binds it for every namespace; the platform
 * never imports that owner.
 */
export interface RealtimeTicketConsumerPort {
  consumeTicket(ticket: string | null | undefined): Promise<RealtimeConnectionUser | null>;
}
