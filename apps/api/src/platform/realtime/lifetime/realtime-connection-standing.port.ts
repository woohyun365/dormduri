import type { RealtimeDisconnectReason } from '@repo/shared/realtime';

export const REALTIME_CONNECTION_STANDING_PORT = Symbol('REALTIME_CONNECTION_STANDING_PORT');

export interface RealtimeConnectionStandingRequest {
  readonly sessionId: string;
  /**
   * The latest reconsent effective time this instance already judged the session against; null before the first
   * judgment. A later effective time makes the owner read the reconsent gate again.
   */
  readonly reconsentEvaluatedThrough: Date | null;
}

export type RealtimeConnectionStanding =
  | {
      readonly sessionId: string;
      readonly open: true;
      /** The session's absolute expiry. */
      readonly expiresAt: Date;
      readonly reconsentEvaluatedThrough: Date | null;
    }
  | { readonly sessionId: string; readonly open: false; readonly reason: RealtimeDisconnectReason };

export interface RealtimeConnectionStandingResult {
  /** The database clock the judgment used. The receiver measures its timers from it, not from its own clock. */
  readonly databaseNow: Date;
  readonly standings: readonly RealtimeConnectionStanding[];
  /** When the next approved version that asks for consent again takes effect. */
  readonly nextReconsentAt: Date | null;
  /** Some sessions kept their stored reconsent gate because reading it again failed; the next recheck retries. */
  readonly incomplete: boolean;
}

/**
 * Judges whether the sessions behind open realtime connections still let a member in. The owner of sessions (auth)
 * binds it; the platform never imports that owner. It answers every requested session.
 */
export interface RealtimeConnectionStandingPort {
  judge(
    requests: readonly RealtimeConnectionStandingRequest[],
  ): Promise<RealtimeConnectionStandingResult>;
}
