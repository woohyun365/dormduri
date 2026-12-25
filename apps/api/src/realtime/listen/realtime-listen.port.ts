/** Injection token of the instance's platform LISTEN connection. */
export const REALTIME_LISTEN_PORT = Symbol('REALTIME_LISTEN_PORT');

/** What one subscriber of a channel receives from the platform LISTEN connection. */
export interface RealtimeListenHandlers {
  /** A notification on the subscribed channel, and on that channel only. */
  onNotification(payload: string): void;
  /**
   * The connection was lost and is back, with every subscribed channel listened again. Notifications sent while it
   * was down are lost, so a subscriber that must not miss work reads its table here.
   */
  onReconnected?(): void;
}

export interface RealtimeListenSubscription {
  unsubscribe(): Promise<void>;
}

/**
 * The one LISTEN connection of an API instance, shared by the Socket.IO adapter (through its facade pool), the
 * notification wake and the session end signal. The platform owns its errors: it reconnects after an `error` or
 * `end`, listens every subscribed channel again and then calls `onReconnected`.
 */
export interface RealtimeListenPort {
  /**
   * The database-wide channel name of `base` for this runtime schema. NOTIFY reaches every session of the database,
   * so a schema other than `public` (an integration sandbox, a local slot) gets its own suffix; a sender passes
   * this name to `pg_notify`.
   */
  channelName(base: string): string;
  subscribe(channel: string, handlers: RealtimeListenHandlers): Promise<RealtimeListenSubscription>;
}

/** Injection token for what lives and ends with the session of the LISTEN connection. */
export const REALTIME_LISTEN_SESSION_PORT = Symbol('REALTIME_LISTEN_SESSION_PORT');

export interface RealtimeListenSessionOwner {
  /** Each new session, once every subscribed channel is listened. It must not throw. */
  sessionOpened(session: {
    query(text: string, values?: unknown[]): Promise<unknown>;
  }): Promise<void>;
  /** The session was lost or is about to close. */
  sessionLost(): void;
}

export interface RealtimeListenSessionPort {
  /** Before the connection starts (a constructor); the connection has one session owner. */
  bindSessionOwner(owner: RealtimeListenSessionOwner): void;
}
