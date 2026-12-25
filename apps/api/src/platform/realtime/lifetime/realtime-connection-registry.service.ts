import { Injectable } from '@nestjs/common';
import type { Socket } from 'socket.io';

export type RealtimeLiveSocket = Pick<Socket, 'emit' | 'disconnect'>;

/** One session with at least one open connection on this instance. */
export interface RealtimeLiveSession {
  readonly sessionId: string;
  readonly userId: string;
  readonly sockets: Set<RealtimeLiveSocket>;
}

export interface RealtimeConnectionRegistryObserver {
  /** A connection joined; the session may have ended between its ticket consumption and this. */
  onRegistered(session: RealtimeLiveSession): void;
  /** The last connection of the session is gone. */
  onSessionReleased(session: RealtimeLiveSession): void;
}

/**
 * The open realtime connections of this instance by session, over every namespace. The gateway base adds a connection
 * once it is admitted and removes it when it closes; the connection lifetime service observes it.
 */
@Injectable()
export class RealtimeConnectionRegistry {
  private readonly sessions = new Map<string, RealtimeLiveSession>();
  private readonly sessionIdsByUser = new Map<string, Set<string>>();
  private readonly sessionBySocket = new Map<RealtimeLiveSocket, RealtimeLiveSession>();
  private observer: RealtimeConnectionRegistryObserver | null = null;

  observe(observer: RealtimeConnectionRegistryObserver | null) {
    this.observer = observer;
  }

  register(socket: RealtimeLiveSocket, user: { id: string; sessionId: string }) {
    if (this.sessionBySocket.has(socket)) return;
    let session = this.sessions.get(user.sessionId);
    if (!session) {
      session = { sessionId: user.sessionId, userId: user.id, sockets: new Set() };
      this.sessions.set(session.sessionId, session);
      const sessionIds = this.sessionIdsByUser.get(user.id) ?? new Set<string>();
      sessionIds.add(session.sessionId);
      this.sessionIdsByUser.set(user.id, sessionIds);
    }
    session.sockets.add(socket);
    this.sessionBySocket.set(socket, session);
    this.observer?.onRegistered(session);
  }

  /** True when the connection was still registered, so a caller closes each connection once. */
  unregister(socket: RealtimeLiveSocket): boolean {
    const session = this.sessionBySocket.get(socket);
    if (!session) return false;
    this.sessionBySocket.delete(socket);
    session.sockets.delete(socket);
    if (session.sockets.size > 0) return true;
    this.sessions.delete(session.sessionId);
    const sessionIds = this.sessionIdsByUser.get(session.userId);
    sessionIds?.delete(session.sessionId);
    if (sessionIds?.size === 0) this.sessionIdsByUser.delete(session.userId);
    this.observer?.onSessionReleased(session);
    return true;
  }

  allSessions(): RealtimeLiveSession[] {
    return [...this.sessions.values()];
  }

  sessionsOfUsers(userIds: readonly string[]): RealtimeLiveSession[] {
    return userIds.flatMap((userId) =>
      [...(this.sessionIdsByUser.get(userId) ?? [])].flatMap((sessionId) => {
        const session = this.sessions.get(sessionId);
        return session ? [session] : [];
      }),
    );
  }
}
