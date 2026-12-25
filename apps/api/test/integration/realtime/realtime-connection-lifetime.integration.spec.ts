import { Inject, Module, type INestApplication } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  ACCOUNT_SESSION_END_CHANNEL,
  AUTH_VERIFICATION_GRANT_HEADER,
} from '@repo/account-contract';
import type { PrismaClient } from '@repo/database/client';
import { legalEffectiveInstant, toLegalKstDate } from '@repo/legal-util';
import {
  REALTIME_DISCONNECT_EVENT,
  realtimeTicketResponseSchema,
  type RealtimeDisconnectReason,
} from '@repo/shared/realtime';
import { io, Manager, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { AuthModule } from '../../../src/auth/auth.module.js';
import { AuthMailOutboxWriter } from '../../../src/auth/mail/auth-mail-outbox-writer.service.js';
import { NOTIFICATION_REALTIME_NAMESPACE } from '../../../src/notifications/realtime/notification-realtime.constants.js';
import { PrismaService } from '../../../src/platform/database/prisma.service.js';
import { createHttpAdapter } from '../../../src/platform/http/http-adapter.js';
import { RealtimeConnectionLimiterService } from '../../../src/realtime/connection/realtime-connection-limiter.service.js';
import { RealtimeGatewayBase } from '../../../src/realtime/connection/realtime-gateway.base.js';
import {
  REALTIME_TICKET_CONSUMER_PORT,
  type RealtimeTicketConsumerPort,
} from '../../../src/realtime/connection/realtime-ticket-consumer.port.js';
import { REALTIME_CONNECTION_LIFETIME_SETTINGS } from '../../../src/realtime/lifetime/realtime-connection-lifetime.service.js';
import { RealtimeConnectionRegistry } from '../../../src/realtime/lifetime/realtime-connection-registry.service.js';
import {
  REALTIME_LISTEN_PORT,
  type RealtimeListenPort,
} from '../../../src/realtime/listen/realtime-listen.port.js';
import { RealtimeMetricsService } from '../../../src/realtime/observability/realtime.metrics.js';
import { registerRealtimeNamespace } from '../../../src/realtime/namespaces/register-realtime-namespace.js';
import { RealtimeModule } from '../../../src/realtime/realtime.module.js';
import realtimePlatformConfig from '../../../src/realtime/realtime-platform.config.js';
import { RealtimeClusterAdapterService } from '../../../src/realtime/transport/realtime-cluster-adapter.service.js';
import { RealtimeIoAdapter } from '../../../src/realtime/transport/realtime-io.adapter.js';
import { createIntegrationAdminPrisma } from '../_support/integration-db.js';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import { createAuthHttpBoundary } from '../auth/auth-http-boundary.fixture.js';
import {
  endMemberSessionsForOperator,
  restrictMemberForOperator,
} from '../auth/end-member-sessions.fixture.js';
import {
  createSessionHttp,
  SESSION_PASSWORD,
  type SignedIn,
} from '../auth/session-http.fixture.js';

const ORIGIN = 'https://realtime.example';
const NEW_PASSWORD = 'Changed13579';
const QUIET_MS = 400;
const DAY_MS = 24 * 60 * 60 * 1_000;
// Longer than this file runs, so only the path under test can close a connection.
const NO_RECHECK_MS = 60 * 60 * 1_000;

// The suite app and two instances at a time share the runtime role's CONNECTION LIMIT (16) with the app of the other
// integration worker. A pool of one keeps this file at 3 x (1 + LISTEN 1) = 6.
const TEST_POOL_MAX = '1';
const ENV = {
  DATABASE_POOL_MAX: TEST_POOL_MAX,
  REALTIME_ALLOWED_ORIGINS: ORIGIN,
  REALTIME_TICKET_IP_LIMIT: '1000',
  REALTIME_TICKET_USER_LIMIT: '1000',
  REALTIME_WS_CONNECT_IP_LIMIT: '1000',
  REALTIME_WS_CONNECT_USER_LIMIT: '1000',
  REALTIME_WS_CONCURRENT_USER_LIMIT: '100',
};

// The API registers one namespace, so the case of two namespaces on one transport adds its own.
const PROBE_REALTIME_NAMESPACE = '/realtime-probe';

class ProbeRealtimeGateway extends RealtimeGatewayBase {
  constructor(
    connectionLimiter: RealtimeConnectionLimiterService,
    realtimeMetrics: RealtimeMetricsService,
    @Inject(REALTIME_TICKET_CONSUMER_PORT) ticketConsumer: RealtimeTicketConsumerPort,
    connections: RealtimeConnectionRegistry,
  ) {
    super(connectionLimiter, realtimeMetrics, ticketConsumer, connections);
  }
}

@Module({
  imports: [RealtimeModule, AuthModule],
  providers: registerRealtimeNamespace({
    namespace: PROBE_REALTIME_NAMESPACE,
    gateway: ProbeRealtimeGateway,
  }),
})
class ProbeRealtimeModule {}

interface RealtimeInstance {
  readonly app: INestApplication;
  readonly url: string;
  readonly applicationName: string;
  metrics(): ReturnType<RealtimeMetricsService['snapshot']>;
}

/** One API instance as main.ts composes it, except for the recheck interval of the connection lifetime. */
async function startInstance(
  applicationName: string,
  recheckIntervalMs: number,
): Promise<RealtimeInstance> {
  for (const [key, value] of Object.entries({
    ...ENV,
    DATABASE_APPLICATION_NAME: applicationName,
  })) {
    vi.stubEnv(key, value);
  }
  try {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule, ProbeRealtimeModule] })
      .overrideProvider(REALTIME_CONNECTION_LIFETIME_SETTINGS)
      .useValue({ recheckIntervalMs })
      .compile();
    const app = moduleRef.createNestApplication(createHttpAdapter(false), { logger: false });
    app.useWebSocketAdapter(
      new RealtimeIoAdapter(
        app,
        app.get<ConfigType<typeof realtimePlatformConfig>>(realtimePlatformConfig.KEY),
        app.get(RealtimeMetricsService),
        app.get(RealtimeClusterAdapterService),
      ),
    );
    await app.listen(0, '127.0.0.1');
    const metrics = app.get(RealtimeMetricsService);
    await vi.waitFor(() => expect(metrics.snapshot().listenConnected).toBe(true), {
      timeout: 5_000,
    });
    return {
      app,
      url: await app.getUrl(),
      applicationName,
      metrics: () => metrics.snapshot(),
    };
  } finally {
    vi.unstubAllEnvs();
  }
}

interface Connection {
  readonly socket: ClientSocket;
  /** Every `realtime.disconnect` payload the client received. */
  readonly told: unknown[];
}

/**
 * Open connections end with their session, account and reconsent on every instance (authentication AU-R163; FN-16,
 * FR-16). The writes go through the suite app, which holds no socket. Coverage: security-boundary, concurrency-race.
 */
describe('Realtime connection lifetime across two API instances', () => {
  // Registered before the suite's own hook, so the suite app, which issues the tickets, takes the small pool and the
  // raised limits too. startInstance unstubs them.
  beforeAll(() => {
    for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
  });
  const suite = useIntegrationTestSuite('realtime_connection_lifetime', {
    truncateBeforeEach: false,
  });
  const sessions = createSessionHttp(suite);
  const auth = createAuthHttpBoundary(suite);
  const connections: Connection[] = [];
  let admin: PrismaClient;
  let accountSeq = 0;

  beforeAll(() => {
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  });

  beforeEach(() => {
    auth.resetThrottles();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const { socket } of connections.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    await admin?.$disconnect();
  });

  async function member() {
    accountSeq += 1;
    const email = `realtime-lifetime-${accountSeq}@kangwon.ac.kr`;
    const account = await sessions.createAccount(email);
    return { id: account.id, email, signIn: () => sessions.signIn(email) };
  }

  function requestTicket(app: INestApplication, session: SignedIn) {
    return request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/realtime/tickets')
      .set('Authorization', `Bearer ${session.accessToken}`);
  }

  async function ticketOf(session: SignedIn) {
    const response = await requestTicket(suite.app, session);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return realtimeTicketResponseSchema.parse(response.body).ticket;
  }

  /** Connects and waits until the server counted the socket, which it does right before it registers it. */
  async function connectWith(instance: RealtimeInstance, ticket: string): Promise<Connection> {
    const before = instance.metrics().totalConnections;
    const socket = io(`${instance.url}${NOTIFICATION_REALTIME_NAMESPACE}`, {
      transports: ['websocket'],
      auth: { ticket },
      extraHeaders: { Origin: ORIGIN },
      reconnection: false,
      forceNew: true,
    });
    const connection: Connection = { socket, told: [] };
    connections.push(connection);
    socket.on(REALTIME_DISCONNECT_EVENT, (payload: unknown) => connection.told.push(payload));
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    await vi.waitFor(() => expect(instance.metrics().totalConnections).toBe(before + 1));
    return connection;
  }

  async function connect(instance: RealtimeInstance, session: SignedIn) {
    return connectWith(instance, await ticketOf(session));
  }

  async function expectClosed(
    closed: readonly Connection[],
    reason: RealtimeDisconnectReason,
    timeout = 5_000,
  ) {
    await vi.waitFor(
      () => {
        for (const { socket, told } of closed) {
          expect({ connected: socket.connected, told }).toEqual({
            connected: false,
            told: [{ reason }],
          });
        }
      },
      { timeout },
    );
  }

  async function expectStillOpen(open: readonly Connection[]) {
    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    for (const { socket, told } of open) {
      expect({ connected: socket.connected, told }).toEqual({ connected: true, told: [] });
    }
  }

  async function publishVersion(id: string, consentRequired: boolean, effectiveDate: string) {
    await auth.adminQuery(
      `INSERT INTO "LegalDocumentVersion" (
         "id", "kind", "version", "title", "summaryItems", "sections", "changeSummary",
         "noticeClass", "consentRequired", "effectiveDate", "contentDigest", "publishedAt"
       ) VALUES (
         $1, 'TERMS_OF_SERVICE'::"LegalDocumentKind", $1, $1, '[]'::jsonb,
         '[{"type":"paragraph","text":"본문"}]'::jsonb, '변경 요약',
         $2::"LegalNoticeClass", $3, $4::date, repeat('0', 64), now() - interval '50 days'
       )`,
      [id, consentRequired ? 'GENERAL' : 'INITIAL', consentRequired, effectiveDate],
    );
  }

  const bearer = (path: string, session: SignedIn) =>
    request(sessions.server()).post(path).set('Authorization', `Bearer ${session.accessToken}`);

  describe('without any signal', () => {
    let instance: RealtimeInstance;

    beforeAll(async () => {
      instance = await startInstance('rt-lifetime-recheck', 500);
    }, 60_000);

    afterAll(async () => {
      await instance?.app.close();
    });

    it('the periodic recheck alone closes the connections of a suspended member', async () => {
      const alice = await member();
      const bob = await member();
      const suspended = await connect(instance, await alice.signIn());
      const bystander = await connect(instance, await bob.signIn());
      const heard = vi.fn();
      const listen = instance.app.get<RealtimeListenPort>(REALTIME_LISTEN_PORT);
      await listen.subscribe(listen.channelName(ACCOUNT_SESSION_END_CHANNEL), {
        onNotification: heard,
      });
      await expectStillOpen([suspended, bystander]);

      await admin.userAccount.update({ where: { id: alice.id }, data: { status: 'BANNED' } });

      await expectClosed([suspended], 'ACCOUNT_RESTRICTED');
      await expectStillOpen([bystander]);
      expect(heard).not.toHaveBeenCalled();
      const metrics = await request(instance.app.getHttpServer() as Parameters<typeof request>[0])
        .get('/internal/metrics')
        .expect(200);
      expect(metrics.text).toMatch(
        /^api_realtime_connection_recheck_duration_seconds_count\{[^}]*outcome="success"[^}]*\} [1-9]/mu,
      );
    });
  });

  describe('with the periodic recheck out of the way', () => {
    let a: RealtimeInstance;
    let b: RealtimeInstance;

    beforeAll(async () => {
      a = await startInstance('rt-lifetime-a', NO_RECHECK_MS);
      b = await startInstance('rt-lifetime-b', NO_RECHECK_MS);
    }, 60_000);

    afterAll(async () => {
      await a?.app.close();
      await b?.app.close();
    });

    const onBoth = async (session: SignedIn) => [
      await connect(a, session),
      await connect(b, session),
    ];

    interface Devices {
      readonly userId: string;
      readonly email: string;
      /** The session whose connections must close. */
      readonly ended: SignedIn;
      /** The member's other session. */
      readonly other: SignedIn;
    }

    it.each<[string, { otherStays: boolean; end: (devices: Devices) => Promise<unknown> }]>([
      [
        'a logout',
        {
          otherStays: true,
          end: ({ ended }) => sessions.logout(ended.accessToken, ended.renewalToken).expect(200),
        },
      ],
      [
        'the end of one other device',
        {
          otherStays: true,
          end: ({ ended, other }) =>
            sessions.revokeSession(other.accessToken, ended.sessionId).expect(200),
        },
      ],
      [
        'the end of all other devices',
        {
          otherStays: true,
          end: ({ other }) => bearer('/auth/sessions/revoke-others', other).expect(200),
        },
      ],
      [
        'the end of every session',
        {
          otherStays: false,
          end: ({ userId }) => endMemberSessionsForOperator(suite, userId),
        },
      ],
      [
        'a password change',
        {
          otherStays: false,
          end: ({ other }) =>
            bearer('/auth/change-password', other)
              .send({ currentPassword: SESSION_PASSWORD, newPassword: NEW_PASSWORD })
              .expect(200),
        },
      ],
      [
        'a password reset',
        {
          otherStays: false,
          end: async ({ email }) => {
            await auth.sendCode('RESET_PASSWORD', email).expect(201);
            const code = await auth.takeIssuedCode('RESET_PASSWORD', email);
            const verified = await auth.verifyCode('RESET_PASSWORD', email, code).expect(201);
            await request(sessions.server())
              .post('/auth/reset-password')
              .set(
                AUTH_VERIFICATION_GRANT_HEADER,
                (verified.body as { resetGrant: string }).resetGrant,
              )
              .send({ newPassword: NEW_PASSWORD })
              .expect(201);
          },
        },
      ],
      [
        'the deletion of the account',
        {
          otherStays: false,
          end: ({ other }) =>
            bearer('/api/users/me/delete', other).send({ password: SESSION_PASSWORD }).expect(201),
        },
      ],
    ])(
      '%s closes the connections of the ended sessions on both and no other',
      async (_, action) => {
        const alice = await member();
        const bob = await member();
        const ended = await alice.signIn();
        const other = await alice.signIn();
        const endedSockets = await onBoth(ended);
        const otherSockets = await onBoth(other);
        const bobSockets = await onBoth(await bob.signIn());

        await action.end({ userId: alice.id, email: alice.email, ended, other });

        await expectClosed(
          action.otherStays ? endedSockets : [...endedSockets, ...otherSockets],
          'SESSION_ENDED',
        );
        await expectStillOpen(action.otherStays ? [...otherSockets, ...bobSockets] : bobSockets);
      },
    );

    it('two namespaces that share one transport are both told why', async () => {
      const alice = await member();
      const session = await alice.signIn();
      const tickets = [await ticketOf(session), await ticketOf(session)];
      const before = a.metrics().totalConnections;
      const manager = new Manager(a.url, {
        transports: ['websocket'],
        extraHeaders: { Origin: ORIGIN },
        reconnection: false,
      });
      const shared = [PROBE_REALTIME_NAMESPACE, NOTIFICATION_REALTIME_NAMESPACE].map(
        (namespace, index): Connection => {
          const socket = manager.socket(namespace, { auth: { ticket: tickets[index] } });
          const connection: Connection = { socket, told: [] };
          socket.on(REALTIME_DISCONNECT_EVENT, (payload: unknown) => connection.told.push(payload));
          connections.push(connection);
          return connection;
        },
      );
      await vi.waitFor(() => expect(a.metrics().totalConnections).toBe(before + 2), {
        timeout: 5_000,
      });
      await expectStillOpen(shared);

      await sessions.logout(session.accessToken, session.renewalToken).expect(200);

      await expectClosed(shared, 'SESSION_ENDED');
    });

    it('counts each closed connection by its reason in the metrics of the instance that closed it', async () => {
      const metric = 'api_realtime_connection_closes_total{';
      const scrape = async () => {
        const { text } = await request(a.app.getHttpServer() as Parameters<typeof request>[0])
          .get('/internal/metrics')
          .expect(200);
        const line = text
          .split('\n')
          .find((row) => row.startsWith(metric) && row.includes('reason="session_ended"'));
        return { closes: Number(line?.split(' ').at(-1) ?? 0), text };
      };
      const alice = await member();
      const session = await alice.signIn();
      const sockets = [await connect(a, session), await connect(a, session)];
      const before = (await scrape()).closes;

      await sessions.logout(session.accessToken, session.renewalToken).expect(200);
      await expectClosed(sockets, 'SESSION_ENDED');

      const after = await scrape();
      expect(after.closes).toBe(before + 2);
      expect(after.text).toMatch(
        /^api_realtime_connection_judgment_duration_seconds_count\{[^}]*outcome="success"[^}]*\} [1-9]/mu,
      );
    });

    it('a suspension written by another database connection closes them as restricted once it signals (FR-16)', async () => {
      const alice = await member();
      const sockets = await onBoth(await alice.signIn());
      const channel = a.app
        .get<RealtimeListenPort>(REALTIME_LISTEN_PORT)
        .channelName(ACCOUNT_SESSION_END_CHANNEL);

      // A signal alone ends nothing: any role of the database can send one.
      const payload = JSON.stringify({ userIds: [alice.id] });
      await admin.$executeRaw`SELECT pg_notify(${channel}, ${payload})`;
      await expectStillOpen(sockets);

      await admin.$transaction([
        admin.userAccount.update({
          where: { id: alice.id },
          data: { status: 'SUSPENDED', suspendedUntil: new Date(Date.now() + DAY_MS) },
        }),
        admin.$executeRaw`SELECT pg_notify(${channel}, ${payload})`,
      ]);

      await expectClosed(sockets, 'ACCOUNT_RESTRICTED');
    });

    it.each([
      ['a suspension with an end', 'SUSPENDED', DAY_MS],
      ['a permanent ban', 'BANNED', null],
    ] as const)(
      '%s decided by an operator closes them, and the session row stays (FR-16)',
      async (_name, status, lastsMs) => {
        const alice = await member();
        const sockets = await onBoth(await alice.signIn());

        await restrictMemberForOperator(suite, admin, {
          userId: alice.id,
          status,
          until: lastsMs === null ? null : new Date(Date.now() + lastsMs),
        });

        await expectClosed(sockets, 'ACCOUNT_RESTRICTED');
        expect(
          await admin.authSession.count({ where: { userId: alice.id, revokedAt: null } }),
        ).toBe(1);
      },
    );

    it('a write that rolls back after its signal tells nobody and closes nothing', async () => {
      const alice = await member();
      const session = await alice.signIn();
      const sockets = await onBoth(session);
      const listen = b.app.get<RealtimeListenPort>(REALTIME_LISTEN_PORT);
      const heard: string[] = [];
      const subscription = await listen.subscribe(listen.channelName(ACCOUNT_SESSION_END_CHANNEL), {
        onNotification: (payload) => heard.push(payload),
      });
      // The mail is the last write of the password change, after the sessions ended and the signal was sent.
      vi.spyOn(suite.app.get(AuthMailOutboxWriter), 'appendPasswordChanged').mockRejectedValueOnce(
        new Error('mail outbox unavailable'),
      );
      const change = () =>
        bearer('/auth/change-password', session).send({
          currentPassword: SESSION_PASSWORD,
          newPassword: NEW_PASSWORD,
        });

      await change().expect(500);
      await expectStillOpen(sockets);
      expect(heard).toEqual([]);

      // Positive control: the same change commits.
      await change().expect(200);
      await expectClosed(sockets, 'SESSION_ENDED');
      expect(heard).toEqual([JSON.stringify({ userIds: [alice.id] })]);
      await subscription.unsubscribe();
    });

    it('the absolute expiry of a session closes its connections at that time', async () => {
      const alice = await member();
      const session = await alice.signIn();
      const ticketForA = await ticketOf(session);
      const ticketForB = await ticketOf(session);
      const { expiresAt } = await admin.authSession.update({
        where: { id: session.sessionId },
        data: { expiresAt: new Date((await suite.prisma.getDatabaseNow()).getTime() + 2_000) },
      });
      const sockets = [await connectWith(a, ticketForA), await connectWith(b, ticketForB)];
      const closedEarly = sockets.some(({ socket }) => !socket.connected);

      await expectClosed(sockets, 'SESSION_ENDED');

      expect(closedEarly).toBe(false);
      const databaseNow = await suite.prisma.getDatabaseNow();
      expect(databaseNow.getTime()).toBeGreaterThanOrEqual(expiresAt.getTime());
    });

    it('a signal sent while the LISTEN connection is down is made up for when it is back', async () => {
      const alice = await member();
      const session = await alice.signIn();
      const [onA, onB] = await onBoth(session);
      const listen = b.app.get<RealtimeListenPort>(REALTIME_LISTEN_PORT);
      const missed = { onNotification: vi.fn(), onReconnected: vi.fn() };
      const subscription = await listen.subscribe(
        listen.channelName(ACCOUNT_SESSION_END_CHANNEL),
        missed,
      );

      const lost = b.metrics().listenConnectionLosses;
      await admin.$queryRaw`
        SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE application_name = ${`${b.applicationName}-listen`}
      `;
      await vi.waitFor(() => expect(b.metrics().listenConnectionLosses).toBe(lost + 1), {
        interval: 5,
      });
      // Ended in the database directly and signalled at once, before the reconnect delay (250 ms or more) is over.
      await admin.$transaction([
        admin.authSession.update({
          where: { id: session.sessionId },
          data: { revokedAt: new Date() },
        }),
        admin.$executeRaw`SELECT pg_notify(${listen.channelName(ACCOUNT_SESSION_END_CHANNEL)}, ${JSON.stringify({ userIds: [alice.id] })})`,
      ]);
      expect(b.metrics().listenConnected).toBe(false);
      await expectClosed([onA!], 'SESSION_ENDED');

      await vi.waitFor(() => expect(missed.onReconnected).toHaveBeenCalledOnce(), {
        timeout: 10_000,
      });
      await expectClosed([onB!], 'SESSION_ENDED');
      expect(missed.onNotification).not.toHaveBeenCalled();
      await subscription.unsubscribe();
    });

    it('a version approved after the connection closes it when that version takes effect, holds the session and refuses its next ticket', async () => {
      const alice = await member();
      const session = await alice.signIn();
      const now = await suite.prisma.getDatabaseNow();
      await admin.authSession.update({
        where: { id: session.sessionId },
        data: { expiresAt: new Date(now.getTime() + 30 * DAY_MS) },
      });
      const tickets = [await ticketOf(session), await ticketOf(session)] as const;
      // A version takes effect at midnight in Korea, so both instances read a database clock that is a few seconds
      // before the next one. Everything else, the ticket and the rows included, keeps the real clock.
      const effectiveDate = toLegalKstDate(new Date(now.getTime() + DAY_MS));
      const effectiveAt = legalEffectiveInstant(effectiveDate);
      const shiftMs = effectiveAt.getTime() - now.getTime() - 4_000;
      for (const instance of [a, b]) {
        const prisma = instance.app.get(PrismaService);
        const readClock = prisma.getDatabaseNow.bind(prisma);
        vi.spyOn(prisma, 'getDatabaseNow').mockImplementation(
          async () => new Date((await readClock()).getTime() + shiftMs),
        );
      }
      const shiftedNow = () => a.app.get(PrismaService).getDatabaseNow();
      const sockets = [await connectWith(a, tickets[0]), await connectWith(b, tickets[1])];

      await publishVersion('lifetime-terms-initial', false, '2026-01-01');
      await publishVersion('lifetime-terms-scheduled', true, effectiveDate);
      // The next judgment, here started by a signal, reads the schedule; the stored check time stays unaware of it.
      const channel = a.app
        .get<RealtimeListenPort>(REALTIME_LISTEN_PORT)
        .channelName(ACCOUNT_SESSION_END_CHANNEL);
      await admin.$executeRaw`SELECT pg_notify(${channel}, ${JSON.stringify({ userIds: [alice.id] })})`;
      await expectStillOpen(sockets);
      expect((await shiftedNow()).getTime()).toBeLessThan(effectiveAt.getTime());
      expect(
        await admin.authSession.findUniqueOrThrow({ where: { id: session.sessionId } }),
      ).toMatchObject({ reconsentRequired: false, reconsentCheckAt: null });

      await expectClosed(sockets, 'RECONSENT_REQUIRED', 10_000);

      expect((await shiftedNow()).getTime()).toBeGreaterThanOrEqual(effectiveAt.getTime());
      expect(
        await admin.authSession.findUniqueOrThrow({ where: { id: session.sessionId } }),
      ).toMatchObject({ reconsentRequired: true, revokedAt: null });
      const refused = await requestTicket(suite.app, session);
      expect(refused.status).toBe(403);
    });

    // The last case: the version it publishes holds every member who signs in later.
    it('a request and a renewal that find their member owes reconsent close that member on both', async () => {
      const asking = await member();
      const renewing = await member();
      const askingSession = await asking.signIn();
      const renewingSession = await renewing.signIn();
      const askingSockets = await onBoth(askingSession);
      const renewingSockets = await onBoth(renewingSession);
      await publishVersion(
        'lifetime-terms-in-effect',
        true,
        toLegalKstDate(new Date(Date.now() - DAY_MS)),
      );
      await admin.authSession.update({
        where: { id: askingSession.sessionId },
        data: { reconsentCheckAt: new Date(Date.now() - 60_000) },
      });
      await expectStillOpen([...askingSockets, ...renewingSockets]);

      await request(sessions.server())
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${askingSession.accessToken}`)
        .expect(403);
      await expectClosed(askingSockets, 'RECONSENT_REQUIRED');

      await expectStillOpen(renewingSockets);
      await sessions.renew(renewingSession.renewalToken).expect(200);
      await expectClosed(renewingSockets, 'RECONSENT_REQUIRED');
    });
  });
});
