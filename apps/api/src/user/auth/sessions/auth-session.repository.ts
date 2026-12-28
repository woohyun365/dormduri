import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { AuthClientKind } from '@repo/account-contract';
import {
  readLegalReconsentSchedule,
  type LegalReconsentSchedule,
} from '#compliance/legal/queries/legal-reconsent-pending.query.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { AccountSessionEndSignal } from './account-session-end-signal.js';
import { isReconsentCheckDue } from './session-lifecycle.policy.js';
import { evaluateSessionReconsent, type SessionReconsentGate } from './session-reconsent.js';

const authenticatedSessionSelect = {
  id: true,
  userId: true,
  sessionTokenExpiresAt: true,
  expiresAt: true,
  revokedAt: true,
  reconsentRequired: true,
  reconsentCheckAt: true,
  renewalSeed: true,
  user: {
    select: {
      id: true,
      email: true,
      kind: true,
      status: true,
      suspendedUntil: true,
      deletedAt: true,
      profileBasics: {
        select: { gender: true, campus: true },
      },
      displayIdentity: {
        select: {
          userId: true,
          nickname: true,
        },
      },
    },
  },
} satisfies Prisma.AuthSessionSelect;

const renewalSessionSelect = {
  id: true,
  userId: true,
  rememberMe: true,
  refreshTokenHash: true,
  previousRefreshTokenHash: true,
  previousRefreshTokenValidUntil: true,
  renewalSeed: true,
  expiresAt: true,
  revokedAt: true,
  user: {
    select: {
      deletedAt: true,
      status: true,
      suspendedUntil: true,
      displayIdentity: {
        select: { userId: true },
      },
    },
  },
} satisfies Prisma.AuthSessionSelect;

const sessionStandingSelect = {
  id: true,
  userId: true,
  expiresAt: true,
  revokedAt: true,
  lastUsedAt: true,
  reconsentRequired: true,
  reconsentCheckAt: true,
  user: {
    select: {
      deletedAt: true,
      status: true,
      suspendedUntil: true,
      profileBasics: { select: { userId: true } },
      displayIdentity: { select: { userId: true } },
    },
  },
} satisfies Prisma.AuthSessionSelect;

export type SessionStandingRecord = Prisma.AuthSessionGetPayload<{
  select: typeof sessionStandingSelect;
}>;

export type AuthenticatedSessionRecord = Prisma.AuthSessionGetPayload<{
  select: typeof authenticatedSessionSelect;
}>;

export type RenewalSessionRecord = Prisma.AuthSessionGetPayload<{
  select: typeof renewalSessionSelect;
}>;

type AuthSessionClient =
  Pick<PrismaService, 'authSession'> | Pick<Prisma.TransactionClient, 'authSession'>;

/** A write that may end a session sends the session end signal with the same transaction (AU-R163). */
type AuthSessionEndClient = Pick<Prisma.TransactionClient, 'authSession' | '$queryRawTyped'>;

/** Session issue writes the session and reads the reconsent gate with one client (AU-R156). */
export type AuthSessionIssueClient = Pick<
  Prisma.TransactionClient,
  'authSession' | 'userAccount' | 'legalDocumentVersion' | 'legalAcceptanceRecord'
>;

export interface AuthSessionCreateInput {
  sessionId: string;
  userId: string;
  rememberMe: boolean;
  sessionTokenHash: string;
  sessionTokenExpiresAt: Date;
  refreshTokenHash: string;
  expiresAt: Date;
  clientKind: AuthClientKind;
  deviceName: string;
  lastUsedAt: Date;
}

const sessionDeviceSelect = {
  id: true,
  clientKind: true,
  deviceName: true,
  createdAt: true,
  lastUsedAt: true,
} satisfies Prisma.AuthSessionSelect;

export type SessionDeviceRecord = Prisma.AuthSessionGetPayload<{
  select: typeof sessionDeviceSelect;
}>;

/** A session that still lets its tokens in: not revoked and before its absolute expiry. */
function activeSessionWhere(userId: string, databaseNow: Date) {
  return {
    userId,
    revokedAt: null,
    expiresAt: { gt: databaseNow },
  } satisfies Prisma.AuthSessionWhereInput;
}

@Injectable()
export class AuthSessionRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessionEndSignal: AccountSessionEndSignal,
  ) {}

  getDatabaseNow(): Promise<Date> {
    return this.prisma.getDatabaseNow();
  }

  runSerializableTransaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.runSerializableTransaction(operation);
  }

  createSessionWithClient(
    client: Pick<Prisma.TransactionClient, 'authSession'>,
    input: AuthSessionCreateInput & SessionReconsentGate,
  ) {
    return client.authSession.create({
      data: {
        id: input.sessionId,
        userId: input.userId,
        rememberMe: input.rememberMe,
        sessionTokenHash: input.sessionTokenHash,
        sessionTokenExpiresAt: input.sessionTokenExpiresAt,
        refreshTokenHash: input.refreshTokenHash,
        expiresAt: input.expiresAt,
        clientKind: input.clientKind,
        deviceName: input.deviceName,
        lastUsedAt: input.lastUsedAt,
        reconsentRequired: input.reconsentRequired,
        reconsentCheckAt: input.reconsentCheckAt,
      },
      select: { id: true },
    });
  }

  findAuthenticatedSessionByAccessTokenHash(
    tokenHash: string,
  ): Promise<AuthenticatedSessionRecord | null> {
    return this.prisma.authSession.findUnique({
      where: { sessionTokenHash: tokenHash },
      select: authenticatedSessionSelect,
    });
  }

  findAuthenticatedSessionById(sessionId: string): Promise<AuthenticatedSessionRecord | null> {
    return this.prisma.authSession.findUnique({
      where: { id: sessionId },
      select: authenticatedSessionSelect,
    });
  }

  /** The rows the open realtime connections are judged on (AU-R163); an id without a row is missing here. */
  findSessionStandings(sessionIds: string[]): Promise<SessionStandingRecord[]> {
    return this.prisma.authSession.findMany({
      where: { id: { in: sessionIds } },
      select: sessionStandingSelect,
    });
  }

  readReconsentSchedule(databaseNow: Date): Promise<LegalReconsentSchedule> {
    return readLegalReconsentSchedule(this.prisma, databaseNow);
  }

  findRenewalSessionById(
    client: AuthSessionClient,
    sessionId: string,
  ): Promise<RenewalSessionRecord | null> {
    return client.authSession.findUnique({
      where: { id: sessionId },
      select: renewalSessionSelect,
    });
  }

  revokeSessionById(
    client: AuthSessionEndClient,
    session: { id: string; userId: string },
    revokedAt: Date,
  ) {
    return this.endSessions(
      client,
      [session.userId],
      { id: session.id, revokedAt: null },
      revokedAt,
    );
  }

  /** Writes the new tokens; a renewal that finds the member owes reconsent also closes their open connections. */
  async rotateRenewalToken(
    client: AuthSessionEndClient,
    input: SessionReconsentGate & {
      sessionId: string;
      userId: string;
      currentRefreshTokenHash: string;
      nextRenewalTokenHash: string;
      nextAccessTokenHash: string;
      nextAccessTokenExpiresAt: Date;
      renewalSeed: string;
      previousRefreshTokenValidUntil: Date;
      rememberMe: boolean;
      databaseNow: Date;
    },
  ) {
    const rotation = await client.authSession.updateMany({
      where: {
        id: input.sessionId,
        rememberMe: input.rememberMe,
        refreshTokenHash: input.currentRefreshTokenHash,
        revokedAt: null,
        expiresAt: {
          gt: input.databaseNow,
        },
      },
      data: {
        previousRefreshTokenHash: input.currentRefreshTokenHash,
        previousRefreshTokenValidUntil: input.previousRefreshTokenValidUntil,
        renewalSeed: input.renewalSeed,
        refreshTokenHash: input.nextRenewalTokenHash,
        sessionTokenHash: input.nextAccessTokenHash,
        sessionTokenExpiresAt: input.nextAccessTokenExpiresAt,
        lastUsedAt: input.databaseNow,
        reconsentRequired: input.reconsentRequired,
        reconsentCheckAt: input.reconsentCheckAt,
      },
    });
    if (rotation.count > 0 && input.reconsentRequired) {
      await this.sessionEndSignal.send(client, [input.userId]);
    }
    return rotation;
  }

  /**
   * Gives the tokens of the latest renewal, still unused, a full access time again for a client that asks for them later
   * (AU-R85). The tokens stay the same. Like a renewal it stores the reconsent gate as it is now.
   */
  async extendUnusedRenewal(
    client: AuthSessionEndClient,
    input: SessionReconsentGate & {
      sessionId: string;
      userId: string;
      refreshTokenHash: string;
      accessTokenExpiresAt: Date;
      previousRefreshTokenValidUntil: Date;
      databaseNow: Date;
    },
  ) {
    const extension = await client.authSession.updateMany({
      where: {
        id: input.sessionId,
        refreshTokenHash: input.refreshTokenHash,
        renewalSeed: { not: null },
        revokedAt: null,
        expiresAt: { gt: input.databaseNow },
      },
      data: {
        previousRefreshTokenValidUntil: input.previousRefreshTokenValidUntil,
        sessionTokenExpiresAt: input.accessTokenExpiresAt,
        lastUsedAt: input.databaseNow,
        reconsentRequired: input.reconsentRequired,
        reconsentCheckAt: input.reconsentCheckAt,
      },
    });
    if (extension.count > 0 && input.reconsentRequired) {
      await this.sessionEndSignal.send(client, [input.userId]);
    }
    return extension;
  }

  /**
   * Stores that the client uses the tokens of the latest renewal: the token they replaced no longer gets them, and is
   * taken for one of another tab for the grace from now (AU-R85). Only the first use finds a seed to clear.
   */
  confirmRenewal(sessionId: string, accessTokenHash: string, previousRefreshTokenValidUntil: Date) {
    return this.prisma.authSession.updateMany({
      where: { id: sessionId, sessionTokenHash: accessTokenHash, renewalSeed: { not: null } },
      data: { renewalSeed: null, previousRefreshTokenValidUntil },
    });
  }

  findLogoutSessionByRenewalId(sessionId: string) {
    return this.prisma.authSession.findUnique({
      where: { id: sessionId },
      select: { id: true, userId: true, refreshTokenHash: true, previousRefreshTokenHash: true },
    });
  }

  findLogoutSessionByAccessTokenHash(tokenHash: string) {
    return this.prisma.authSession.findUnique({
      where: { sessionTokenHash: tokenHash },
      select: { id: true, userId: true },
    });
  }

  /**
   * Reads the reconsent gate again for a session whose check time passed and stores the result on the session
   * if it is not revoked (AU-R156). The read and the write share one serializable transaction: a consent that
   * commits in between (and clears the marks) makes this transaction retry and read the consent, so it never
   * writes back a mark the consent cleared.
   *
   * `effectiveAt` is an effective time the stored check time may not know, because the version was approved after the
   * session was issued (AU-R163); the gate is then read again whatever the stored check time says.
   */
  async refreshReconsentGate(
    sessionId: string,
    userId: string,
    options: { effectiveAt?: Date } = {},
  ): Promise<SessionReconsentGate> {
    const databaseNow = await this.prisma.getDatabaseNow();
    return this.prisma.runSerializableTransaction(async (tx) => {
      // Parallel requests of one session all find its check time passed. The first to commit stores the gate; the
      // retry of each other one then finds a gate that is not due and keeps it instead of writing the row again.
      const stored = await tx.authSession.findUnique({
        where: { id: sessionId },
        select: { reconsentRequired: true, reconsentCheckAt: true },
      });
      if (
        !options.effectiveAt &&
        stored &&
        !isReconsentCheckDue(stored.reconsentCheckAt, databaseNow)
      ) {
        return {
          reconsentRequired: stored.reconsentRequired,
          reconsentCheckAt: stored.reconsentCheckAt,
        };
      }
      const gate = await evaluateSessionReconsent(tx, userId, databaseNow);
      const marked = await tx.authSession.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: gate,
      });
      if (marked.count > 0 && gate.reconsentRequired) {
        await this.sessionEndSignal.send(tx, [userId]);
      }
      return gate;
    });
  }

  /** The member's active sessions, most recently used first. */
  listActiveSessions(userId: string, databaseNow: Date): Promise<SessionDeviceRecord[]> {
    return this.prisma.authSession.findMany({
      where: activeSessionWhere(userId, databaseNow),
      orderBy: [{ lastUsedAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
      select: sessionDeviceSelect,
    });
  }

  /** Ends one of the member's own active sessions; another member's or an ended session matches nothing. */
  revokeActiveSessionOfUser(userId: string, sessionId: string, databaseNow: Date) {
    return this.prisma.$transaction((tx) =>
      this.endSessions(
        tx,
        [userId],
        { id: sessionId, ...activeSessionWhere(userId, databaseNow) },
        databaseNow,
      ),
    );
  }

  /** Ends the member's other active sessions in one statement and keeps the requesting one. */
  revokeOtherActiveSessionsOfUser(userId: string, keepSessionId: string, databaseNow: Date) {
    return this.prisma.$transaction((tx) =>
      this.endSessions(
        tx,
        [userId],
        { ...activeSessionWhere(userId, databaseNow), id: { not: keepSessionId } },
        databaseNow,
      ),
    );
  }

  revokeSessionsByIds(sessionIds: string[], userIds: string[], revokedAt: Date) {
    return this.prisma.$transaction((tx) =>
      this.endSessions(tx, userIds, { id: { in: sessionIds }, revokedAt: null }, revokedAt),
    );
  }

  /**
   * One statement ends the sessions and the signal of the same transaction names their members, at the database's
   * default isolation: nothing is read first, so there is no race to guard.
   */
  private async endSessions(
    tx: AuthSessionEndClient,
    userIds: string[],
    where: Prisma.AuthSessionWhereInput,
    revokedAt: Date,
  ) {
    const ended = await tx.authSession.updateMany({ where, data: { revokedAt } });
    if (ended.count > 0) await this.sessionEndSignal.send(tx, userIds);
    return ended;
  }
}
