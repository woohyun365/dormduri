import { createHash } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@repo/database/client';
import { realtimeTicketResponseSchema } from '@repo/shared/realtime';
import { AuthRetentionDisposalTasks } from '#user/auth/operations/cleanup/auth-retention-disposal.tasks.js';
import { RetentionWorkerPrismaService } from '#platform/database/prisma.service.js';
import {
  REALTIME_TICKET_CONSUMER_PORT,
  type RealtimeTicketConsumerPort,
} from '#platform/realtime/connection/realtime-ticket-consumer.port.js';
import { runRetentionDisposalTask } from '#compliance/retention/application/retention-disposal-runner.js';
import {
  createIntegrationApp,
  type IntegrationAppContext,
} from '#api-test/integration/_support/integration-app.js';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import { createAuthHttpBoundary } from '../../user/auth/auth-http-boundary.fixture.js';
import { endMemberSessionsForOperator } from '../../user/auth/end-member-sessions.fixture.js';
import { createSessionHttp } from '../../user/auth/session-http.fixture.js';

/**
 * The auth realtime ticket (realtime platform plan D-RT3) on two API instances over one database: the instance that
 * issues a ticket is not the one the socket reaches, so the ticket lives in the database, is used once, expires on the
 * database clock and follows its session. Coverage: concurrency-race, db-time-boundary, security-boundary.
 */
describe('Auth realtime ticket across two API instances', () => {
  const suite = useIntegrationTestSuite('auth_realtime_ticket');
  const auth = createAuthHttpBoundary(suite);
  const sessions = createSessionHttp(suite);
  let other: IntegrationAppContext | null = null;
  let admin: PrismaClient | null = null;

  const otherInstance = () => {
    if (!other) throw new Error('second instance is not initialized');
    return other.app.get<RealtimeTicketConsumerPort>(REALTIME_TICKET_CONSUMER_PORT);
  };
  const adminPrisma = () => {
    if (!admin) throw new Error('admin client is not initialized');
    return admin;
  };

  beforeAll(async () => {
    // The suite's own app is instance A; this second Nest app on the same database is instance B.
    other = await createIntegrationApp();
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  });

  afterAll(async () => {
    await admin?.$disconnect();
    await other?.app.close();
  });

  beforeEach(() => {
    auth.resetThrottles();
  });

  async function signedInMember(email = 'realtime@kangwon.ac.kr') {
    const account = await sessions.createAccount(email);
    return { account, session: await sessions.signIn(email) };
  }

  async function issueOnInstanceA(accessToken: string) {
    const response = await request(sessions.server())
      .post('/api/realtime/tickets')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return realtimeTicketResponseSchema.parse(response.body);
  }

  it('a ticket issued on one instance opens the socket on the other once, for its session', async () => {
    const { account, session } = await signedInMember();

    const issued = await issueOnInstanceA(session.accessToken);

    const rows = await adminPrisma().authRealtimeTicket.findMany();
    expect(rows).toEqual([
      {
        ticketHash: createHash('sha256').update(issued.ticket).digest('hex'),
        sessionId: session.sessionId,
        userId: account.id,
        expiresAt: new Date(issued.expiresAt),
        createdAt: expect.any(Date) as Date,
      },
    ]);
    // Issue counts 60 seconds on the database clock.
    expect(rows[0]!.expiresAt.getTime() - rows[0]!.createdAt.getTime()).toBe(60_000);

    await expect(otherInstance().consumeTicket(issued.ticket)).resolves.toEqual({
      id: account.id,
      sessionId: session.sessionId,
      accountKind: 'member',
    });
    await expect(otherInstance().consumeTicket(issued.ticket)).resolves.toBeNull();
    expect(await adminPrisma().authRealtimeTicket.count()).toBe(0);
  });

  it('two instances that race on one ticket admit exactly one socket', async () => {
    const { session } = await signedInMember();
    const issued = await issueOnInstanceA(session.accessToken);
    const instanceA = suite.app.get<RealtimeTicketConsumerPort>(REALTIME_TICKET_CONSUMER_PORT);

    const results = await Promise.all([
      instanceA.consumeTicket(issued.ticket),
      otherInstance().consumeTicket(issued.ticket),
      instanceA.consumeTicket(issued.ticket),
      otherInstance().consumeTicket(issued.ticket),
    ]);

    expect(results.filter((result) => result !== null)).toHaveLength(1);
  });

  it('a ticket past its expiry on the database clock is refused and left for the retention sweep', async () => {
    const { session } = await signedInMember();
    const issued = await issueOnInstanceA(session.accessToken);
    await adminPrisma().$executeRaw`
      UPDATE "AuthRealtimeTicket" SET "expiresAt" = CURRENT_TIMESTAMP - interval '1 second'
    `;

    await expect(otherInstance().consumeTicket(issued.ticket)).resolves.toBeNull();
    // The expired row stays for the retention sweep; it can never open a socket.
    expect(await adminPrisma().authRealtimeTicket.count()).toBe(1);
  });

  it('the retention sweep task deletes unused expired tickets on the worker connection and keeps live ones', async () => {
    const { session } = await signedInMember();
    const expired = await issueOnInstanceA(session.accessToken);
    const live = await issueOnInstanceA(session.accessToken);
    const expiredHash = createHash('sha256').update(expired.ticket).digest('hex');
    await adminPrisma().$executeRaw`
      UPDATE "AuthRealtimeTicket" SET "expiresAt" = CURRENT_TIMESTAMP - interval '1 second'
      WHERE "ticketHash" = ${expiredHash}
    `;
    const task = suite.app
      .get(AuthRetentionDisposalTasks)
      .all.find((candidate) => candidate.name === 'auth-realtime-ticket');
    if (!task) throw new Error('auth-realtime-ticket disposal task required');

    const run = await runRetentionDisposalTask(suite.app.get(RetentionWorkerPrismaService), task, {
      now: new Date(),
      runDeadlineMs: Date.now() + 60_000,
    });

    expect(run).toMatchObject({ disposedCount: 1, oldestDueAt: null, stoppedBy: 'drained' });
    const remaining = await adminPrisma().authRealtimeTicket.findMany({
      select: { ticketHash: true },
    });
    expect(remaining).toEqual([
      { ticketHash: createHash('sha256').update(live.ticket).digest('hex') },
    ]);
    const records = await adminPrisma().dataDisposalRecord.findMany({
      where: { task: 'auth-realtime-ticket' },
      select: { deletedCount: true, batchCount: true },
    });
    expect(records).toEqual([{ deletedCount: 1, batchCount: 1 }]);
  });

  it('a ticket whose session was revoked after issue is refused', async () => {
    const { account, session } = await signedInMember();
    const issued = await issueOnInstanceA(session.accessToken);

    await endMemberSessionsForOperator(suite, account.id);

    await expect(otherInstance().consumeTicket(issued.ticket)).resolves.toBeNull();
  });

  it('a session row that goes away takes its tickets with it', async () => {
    const { session } = await signedInMember();
    await issueOnInstanceA(session.accessToken);
    await issueOnInstanceA(session.accessToken);

    await adminPrisma().authSession.delete({ where: { id: session.sessionId } });

    expect(await adminPrisma().authRealtimeTicket.count()).toBe(0);
  });

  it('a synthetic account takes a ticket and the consumption says it is synthetic', async () => {
    const { account, session } = await signedInMember('synthetic-realtime@kangwon.ac.kr');
    await adminPrisma().userAccount.update({
      where: { id: account.id },
      data: { kind: 'SYNTHETIC_OWNER_CHECK' },
    });

    const issued = await issueOnInstanceA(session.accessToken);

    await expect(otherInstance().consumeTicket(issued.ticket)).resolves.toEqual({
      id: account.id,
      sessionId: session.sessionId,
      accountKind: 'synthetic',
    });
  });

  it('an unauthenticated request gets no ticket and writes no row', async () => {
    const response = await request(sessions.server()).post('/api/realtime/tickets');

    expect(response.status).toBe(401);
    expect(await adminPrisma().authRealtimeTicket.count()).toBe(0);
  });
});
