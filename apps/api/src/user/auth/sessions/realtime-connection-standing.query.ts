import { Injectable, Logger } from '@nestjs/common';
import type {
  RealtimeConnectionStanding,
  RealtimeConnectionStandingPort,
  RealtimeConnectionStandingRequest,
  RealtimeConnectionStandingResult,
} from '#platform/realtime/lifetime/realtime-connection-standing.port.js';
import { errorType } from '#platform/observability/logging/error-type.js';
import { resolveAccountRestriction } from './account-restriction.policy.js';
import { AuthSessionRepository, type SessionStandingRecord } from './auth-session.repository.js';
import {
  isReconsentCheckDue,
  resolveSessionStandingRejectionReason,
} from './session-lifecycle.policy.js';

/** Of the six connections of the runtime pool, so requests keep some while many sessions are read again. */
export const RECONSENT_REEVALUATION_CONCURRENCY = 4;

interface ReconsentEvaluation {
  readonly reconsentRequired: boolean;
  /** The effective time the evaluation covers. */
  readonly through: Date | null;
}

/**
 * Judges the sessions behind open realtime connections with the session rules of the HTTP guard, by the database clock
 * and without an access token (AU-R163): an ended session, then a restricted account, then a member who owes reconsent.
 * Each closes the connection, whatever routes the guard leaves open to that member (AU-R156, AU-R164).
 * When a version that asks again took effect after the session was last issued or renewed, the gate is read again even
 * if the stored check time does not know that version, and the result is stored on the session (AU-R156).
 */
@Injectable()
export class RealtimeConnectionStandingQuery implements RealtimeConnectionStandingPort {
  private readonly logger = new Logger('RealtimeConnectionStanding');
  private readonly reevaluations = new Map<string, Promise<ReconsentEvaluation>>();
  private readonly waiting: Array<() => void> = [];
  private running = 0;

  constructor(private readonly repository: AuthSessionRepository) {}

  async judge(
    requests: readonly RealtimeConnectionStandingRequest[],
  ): Promise<RealtimeConnectionStandingResult> {
    // The clock is read first: a session that ends after it is caught by the signal of that write.
    const databaseNow = await this.repository.getDatabaseNow();
    const [records, schedule] = await Promise.all([
      this.repository.findSessionStandings(requests.map((request) => request.sessionId)),
      this.repository.readReconsentSchedule(databaseNow),
    ]);
    const recordById = new Map(records.map((record) => [record.id, record]));
    let incomplete = false;
    const standings = await Promise.all(
      requests.map((request) =>
        this.judgeSession(
          request,
          recordById.get(request.sessionId) ?? null,
          schedule.latestEffectiveAt,
          databaseNow,
        ).catch((error: unknown): RealtimeConnectionStanding => {
          const record = recordById.get(request.sessionId);
          if (!record) throw error;
          // The stored gate let this session in, so it stays open and the next recheck reads the gate again.
          incomplete = true;
          this.logger.warn(
            `[RealtimeConnectionStanding] reconsent evaluation failed errorType=${errorType(error)}`,
          );
          return record.reconsentRequired
            ? closed(record.id, 'RECONSENT_REQUIRED')
            : open(record, request.reconsentEvaluatedThrough);
        }),
      ),
    );
    return { databaseNow, standings, nextReconsentAt: schedule.nextEffectiveAt, incomplete };
  }

  private async judgeSession(
    request: RealtimeConnectionStandingRequest,
    record: SessionStandingRecord | null,
    latestEffectiveAt: Date | null,
    databaseNow: Date,
  ): Promise<RealtimeConnectionStanding> {
    if (
      !record ||
      resolveSessionStandingRejectionReason(record, databaseNow) ||
      !record.user.profileBasics
    ) {
      return closed(request.sessionId, 'SESSION_ENDED');
    }
    if (resolveAccountRestriction(record.user, databaseNow)) {
      return closed(record.id, 'ACCOUNT_RESTRICTED');
    }

    const checkDue = isReconsentCheckDue(record.reconsentCheckAt, databaseNow);
    if (record.reconsentRequired && !checkDue) {
      return closed(record.id, 'RECONSENT_REQUIRED');
    }
    // Sign-in and renewal evaluated the gate at `lastUsedAt`.
    const unevaluated =
      latestEffectiveAt !== null &&
      record.lastUsedAt < latestEffectiveAt &&
      (request.reconsentEvaluatedThrough === null ||
        request.reconsentEvaluatedThrough < latestEffectiveAt);
    if (!checkDue && !unevaluated) {
      return open(record, latestEffectiveAt);
    }
    const evaluation = await this.reevaluate(record, latestEffectiveAt, unevaluated);
    return evaluation.reconsentRequired
      ? closed(record.id, 'RECONSENT_REQUIRED')
      : open(record, evaluation.through);
  }

  /** One evaluation of a session at a time; judgments that need it meanwhile share it. */
  private reevaluate(
    record: SessionStandingRecord,
    through: Date | null,
    unevaluated: boolean,
  ): Promise<ReconsentEvaluation> {
    const running = this.reevaluations.get(record.id);
    if (running) return running;
    const evaluation = this.withSlot(async () => {
      const gate = await this.repository.refreshReconsentGate(
        record.id,
        record.userId,
        unevaluated && through ? { effectiveAt: through } : {},
      );
      return { reconsentRequired: gate.reconsentRequired, through };
    }).finally(() => this.reevaluations.delete(record.id));
    this.reevaluations.set(record.id, evaluation);
    return evaluation;
  }

  private async withSlot<T>(operation: () => Promise<T>): Promise<T> {
    if (this.running >= RECONSENT_REEVALUATION_CONCURRENCY) {
      // The finishing operation hands its slot over, so `running` does not change.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.running += 1;
    }
    try {
      return await operation();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.running -= 1;
    }
  }
}

function open(
  record: SessionStandingRecord,
  reconsentEvaluatedThrough: Date | null,
): RealtimeConnectionStanding {
  return {
    sessionId: record.id,
    open: true,
    expiresAt: record.expiresAt,
    reconsentEvaluatedThrough,
  };
}

function closed(
  sessionId: string,
  reason: Extract<RealtimeConnectionStanding, { open: false }>['reason'],
): RealtimeConnectionStanding {
  return { sessionId, open: false, reason };
}
