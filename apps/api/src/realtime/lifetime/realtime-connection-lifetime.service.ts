import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  ACCOUNT_SESSION_END_CHANNEL,
  accountSessionEndSignalPayloadSchema,
} from '@repo/account-contract';
import {
  REALTIME_DISCONNECT_EVENT,
  type RealtimeDisconnectEvent,
  type RealtimeDisconnectReason,
} from '@repo/shared/realtime';
import {
  REALTIME_LISTEN_PORT,
  type RealtimeListenPort,
  type RealtimeListenSubscription,
} from '../listen/realtime-listen.port.js';
import {
  RealtimeMetricsService,
  type RealtimeConnectionJudgmentOutcome,
} from '../observability/realtime.metrics.js';
import {
  RealtimeConnectionRegistry,
  type RealtimeConnectionRegistryObserver,
  type RealtimeLiveSession,
  type RealtimeLiveSocket,
} from './realtime-connection-registry.service.js';
import {
  REALTIME_CONNECTION_STANDING_PORT,
  type RealtimeConnectionStandingPort,
} from './realtime-connection-standing.port.js';

export interface RealtimeConnectionLifetimeSettings {
  /** How long a missed signal can leave an ended session's connection open. */
  readonly recheckIntervalMs: number;
}

export const REALTIME_CONNECTION_LIFETIME_SETTINGS = Symbol(
  'REALTIME_CONNECTION_LIFETIME_SETTINGS',
);
/** AU-R163: the periodic recheck closes a connection within 60 seconds even when no signal arrived. */
export const REALTIME_CONNECTION_LIFETIME_DEFAULTS: RealtimeConnectionLifetimeSettings = {
  recheckIntervalMs: 60_000,
};
/** A longer Node.js timer fires at once, so a later time is reached by arming the timer again. */
export const REALTIME_CONNECTION_TIMER_MAX_DELAY_MS = 2 ** 31 - 1;

function errorType(error: unknown) {
  return error instanceof Error ? error.name : typeof error;
}

type JudgmentRecorder = (outcome: RealtimeConnectionJudgmentOutcome, seconds: number) => void;

/**
 * Closes the open connections of this instance whose session ended, whose account was restricted or whose member
 * owes reconsent (AU-R163). Four things start a judgment: a session end signal, a new connection, a time the
 * database gave earlier (session expiry, reconsent effective time) and the periodic recheck, which also runs when the
 * LISTEN connection comes back. NOTIFY carries no permission check, so a signal only starts a judgment and the
 * database alone decides. A failed judgment keeps the connections and the next recheck tries again.
 */
@Injectable()
export class RealtimeConnectionLifetimeService
  implements RealtimeConnectionRegistryObserver, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger('RealtimeConnectionLifetime');
  private readonly evaluatedThrough = new Map<RealtimeLiveSession, Date>();
  private readonly expiryTimers = new Map<RealtimeLiveSession, NodeJS.Timeout>();
  private readonly judgments = new Set<Promise<void>>();
  private newSessions = new Set<RealtimeLiveSession>();
  private judgingNewSessions = false;
  private rechecking = false;
  private recheckRequested = false;
  private reconsentTimer: NodeJS.Timeout | null = null;
  private recheckTimer: NodeJS.Timeout | null = null;
  private subscription: RealtimeListenSubscription | null = null;
  private stopped = false;

  constructor(
    private readonly registry: RealtimeConnectionRegistry,
    @Inject(REALTIME_CONNECTION_STANDING_PORT)
    private readonly standing: RealtimeConnectionStandingPort,
    @Inject(REALTIME_LISTEN_PORT)
    private readonly listen: RealtimeListenPort,
    private readonly metrics: RealtimeMetricsService,
    @Inject(REALTIME_CONNECTION_LIFETIME_SETTINGS)
    private readonly settings: RealtimeConnectionLifetimeSettings,
  ) {}

  async onApplicationBootstrap() {
    this.stopped = false;
    this.registry.observe(this);
    this.recheckTimer = setInterval(() => this.requestRecheck(), this.settings.recheckIntervalMs);
    this.recheckTimer.unref();
    this.subscription = await this.listen.subscribe(
      this.listen.channelName(ACCOUNT_SESSION_END_CHANNEL),
      {
        onNotification: (payload) => this.handleSignal(payload),
        // Signals sent while the connection was down are lost.
        onReconnected: () => this.requestRecheck(),
      },
    );
  }

  async onModuleDestroy() {
    this.stopped = true;
    this.registry.observe(null);
    if (this.recheckTimer) clearInterval(this.recheckTimer);
    if (this.reconsentTimer) clearTimeout(this.reconsentTimer);
    for (const timer of this.expiryTimers.values()) clearTimeout(timer);
    this.recheckTimer = null;
    this.reconsentTimer = null;
    this.expiryTimers.clear();
    this.evaluatedThrough.clear();
    this.newSessions.clear();
    const subscription = this.subscription;
    this.subscription = null;
    await subscription?.unsubscribe();
    // The judgments read the database, so they end before the Prisma clients disconnect.
    await Promise.all(this.judgments);
  }

  onRegistered(session: RealtimeLiveSession) {
    this.newSessions.add(session);
    void this.judgeNewSessions();
  }

  onSessionReleased(session: RealtimeLiveSession) {
    this.newSessions.delete(session);
    this.evaluatedThrough.delete(session);
    this.clearExpiryTimer(session);
  }

  private handleSignal(payload: string) {
    if (this.stopped) return;
    const userIds = parseSignalUserIds(payload);
    if (!userIds) {
      this.logger.warn('[RealtimeConnectionLifetime] session end signal ignored: invalid payload');
      return;
    }
    // Never merged with a judgment that already runs: that one may have read the database before this commit.
    void this.judge(this.registry.sessionsOfUsers(userIds));
  }

  /** Connections that join while a judgment of new connections runs share the next one. */
  private async judgeNewSessions() {
    if (this.judgingNewSessions) return;
    this.judgingNewSessions = true;
    try {
      while (this.newSessions.size > 0 && !this.stopped) {
        const sessions = [...this.newSessions];
        this.newSessions = new Set();
        await this.judge(sessions);
      }
    } finally {
      this.judgingNewSessions = false;
    }
  }

  /** One recheck of every connection at a time; requests that arrive while it runs share one more after it. */
  private requestRecheck() {
    this.recheckRequested = true;
    if (!this.rechecking) void this.runRechecks();
  }

  private async runRechecks() {
    this.rechecking = true;
    try {
      while (this.recheckRequested && !this.stopped) {
        this.recheckRequested = false;
        // Timed apart: the few rechecks of every connection would be lost among the judgments of one member.
        await this.judge(this.registry.allSessions(), (outcome, seconds) =>
          this.metrics.recordConnectionRecheck(outcome, seconds),
        );
      }
    } finally {
      this.rechecking = false;
    }
  }

  private judge(
    sessions: readonly RealtimeLiveSession[],
    record: JudgmentRecorder = (outcome, seconds) =>
      this.metrics.recordConnectionJudgment(outcome, seconds),
  ): Promise<void> {
    if (sessions.length === 0 || this.stopped) return Promise.resolve();
    const judgment = this.runJudgment(sessions, record).finally(() =>
      this.judgments.delete(judgment),
    );
    this.judgments.add(judgment);
    return judgment;
  }

  private async runJudgment(sessions: readonly RealtimeLiveSession[], record: JudgmentRecorder) {
    // Only the connections open now: one that joins during the judgment gets its own.
    const judged = new Map(
      sessions.map((session) => [session.sessionId, { session, sockets: [...session.sockets] }]),
    );
    const startedAt = performance.now();
    const seconds = () => (performance.now() - startedAt) / 1_000;
    try {
      const result = await this.standing.judge(
        sessions.map((session) => ({
          sessionId: session.sessionId,
          reconsentEvaluatedThrough: this.evaluatedThrough.get(session) ?? null,
        })),
      );
      record(result.incomplete ? 'partial' : 'success', seconds());
      if (this.stopped) return;
      for (const standing of result.standings) {
        const target = judged.get(standing.sessionId);
        if (!target) continue;
        if (!standing.open) {
          this.close(target.sockets, standing.reason);
        } else if (target.session.sockets.size > 0) {
          this.rememberEvaluation(target.session, standing.reconsentEvaluatedThrough);
          this.armExpiryTimer(target.session, standing.expiresAt, result.databaseNow);
        }
      }
      this.armReconsentTimer(result.nextReconsentAt, result.databaseNow);
    } catch (error) {
      record('failure', seconds());
      this.logger.warn(
        `[RealtimeConnectionLifetime] judgment failed errorType=${errorType(error)} sessions=${sessions.length}`,
      );
    }
  }

  /**
   * Takes the connections out first, so two judgments that find the same end close each once. Every one is told before
   * any is closed: namespaces of one client share a transport, which the first `disconnect(true)` closes for all.
   */
  private close(sockets: readonly RealtimeLiveSocket[], reason: RealtimeDisconnectReason) {
    const closing = sockets.filter((socket) => this.registry.unregister(socket));
    for (const socket of closing) {
      socket.emit(REALTIME_DISCONNECT_EVENT, { reason } satisfies RealtimeDisconnectEvent);
    }
    for (const socket of closing) {
      socket.disconnect(true);
      this.metrics.recordConnectionClosed(reason);
    }
  }

  /** Judgments may finish out of order, so the remembered effective time only moves forward. */
  private rememberEvaluation(session: RealtimeLiveSession, through: Date | null) {
    const known = this.evaluatedThrough.get(session);
    if (through && (!known || known < through)) this.evaluatedThrough.set(session, through);
  }

  private armExpiryTimer(session: RealtimeLiveSession, expiresAt: Date, databaseNow: Date) {
    this.clearExpiryTimer(session);
    const timer = setTimeout(
      () => {
        this.expiryTimers.delete(session);
        // The judgment compares with the database clock; a timer that fired early arms the next one.
        void this.judge([session]);
      },
      timerDelay(expiresAt, databaseNow),
    );
    timer.unref();
    this.expiryTimers.set(session, timer);
  }

  private clearExpiryTimer(session: RealtimeLiveSession) {
    clearTimeout(this.expiryTimers.get(session));
    this.expiryTimers.delete(session);
  }

  private armReconsentTimer(effectiveAt: Date | null, databaseNow: Date) {
    if (this.reconsentTimer) clearTimeout(this.reconsentTimer);
    this.reconsentTimer = null;
    if (!effectiveAt) return;
    this.reconsentTimer = setTimeout(
      () => {
        this.reconsentTimer = null;
        this.requestRecheck();
      },
      timerDelay(effectiveAt, databaseNow),
    );
    this.reconsentTimer.unref();
  }
}

function timerDelay(at: Date, databaseNow: Date) {
  const remaining = at.getTime() - databaseNow.getTime();
  return Math.min(Math.max(remaining, 1), REALTIME_CONNECTION_TIMER_MAX_DELAY_MS);
}

function parseSignalUserIds(payload: string): string[] | null {
  let value: unknown;
  try {
    value = JSON.parse(payload);
  } catch {
    return null;
  }
  const parsed = accountSessionEndSignalPayloadSchema.safeParse(value);
  return parsed.success ? parsed.data.userIds : null;
}
