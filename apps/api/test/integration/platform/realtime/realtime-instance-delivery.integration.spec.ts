import type { INestApplication } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { PrismaClient } from '@repo/database/client';
import { realtimeTicketResponseSchema } from '@repo/shared/realtime';
import { MessageType } from 'socket.io-adapter';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../../../src/app/app.module.js';
import { CHAT_REALTIME_NAMESPACE } from '#matching/chat/realtime/chat-realtime.constants.js';
import { NOTIFICATION_REALTIME_NAMESPACE } from '#engagement/notifications/realtime/notification-realtime.constants.js';
import { NotificationRealtimePublisher } from '#engagement/notifications/realtime/notification-realtime-publisher.js';
import { createHttpAdapter } from '#platform/http/http-adapter.js';
import {
  REALTIME_LISTEN_PORT,
  type RealtimeListenPort,
} from '#platform/realtime/listen/realtime-listen.port.js';
import { RealtimeMetricsService } from '#platform/realtime/observability/realtime.metrics.js';
import realtimePlatformConfig, {
  DEFAULT_REALTIME_ADAPTER_MESSAGE_KEY_BASE64,
} from '#platform/realtime/realtime-platform.config.js';
import { realtimeUserRoom } from '#platform/realtime/realtime.constants.js';
import {
  REALTIME_ADAPTER_CHANNEL_BASE,
  RealtimeClusterAdapterService,
} from '#platform/realtime/transport/realtime-cluster-adapter.service.js';
import { RealtimeAdapterMessageSeal } from '#platform/realtime/transport/realtime-adapter-message-seal.js';
import { RealtimeIoAdapter } from '#platform/realtime/transport/realtime-io.adapter.js';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import { createSessionHttp } from '../../user/auth/session-http.fixture.js';

const ORIGIN = 'https://realtime.example';
const EVENT = 'realtime.test';
const QUIET_MS = 400;

interface RealtimeInstance {
  readonly app: INestApplication;
  readonly url: string;
  readonly applicationName: string;
  publish(userId: string, payload: unknown, eventName?: string): void;
  metrics(): ReturnType<RealtimeMetricsService['snapshot']>;
}

// The suite app and up to three instances run at once and share the runtime role's CONNECTION LIMIT (16) with the app of
// the other integration worker (pool 6 + LISTEN 1). A pool of one keeps this file at 4 x (1 + LISTEN 1) = 8.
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

/** One API instance as main.ts composes it: the realtime IoAdapter with the cluster adapter, on a real port. */
async function startInstance(
  applicationName: string,
  env: Record<string, string> = {},
): Promise<RealtimeInstance> {
  for (const [key, value] of Object.entries({
    ...ENV,
    ...env,
    DATABASE_APPLICATION_NAME: applicationName,
  })) {
    vi.stubEnv(key, value);
  }
  try {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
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
    // The namespace server that NotificationRealtimeGateway binds to the outbox publisher.
    const namespaceServer = app.get(NotificationRealtimePublisher, { strict: false })['server'];
    await vi.waitFor(() => expect(metrics.snapshot().listenConnected).toBe(true), {
      timeout: 5_000,
    });
    return {
      app,
      url: await app.getUrl(),
      applicationName,
      publish: (userId, payload, eventName = EVENT) => {
        namespaceServer!.to(realtimeUserRoom(userId)).emit(eventName, payload);
      },
      metrics: () => metrics.snapshot(),
    };
  } finally {
    vi.unstubAllEnvs();
  }
}

/**
 * Socket.IO adapter delivery across two API instances on one database (FN-08·FN-09·FN-14·FN-15). Coverage: security-boundary, concurrency-race.
 */
describe('Realtime delivery across two API instances', () => {
  // Registered before the suite's own hook, so the suite app takes the small pool too. startInstance unstubs it.
  beforeAll(() => {
    vi.stubEnv('DATABASE_POOL_MAX', TEST_POOL_MAX);
  });
  const suite = useIntegrationTestSuite('realtime_instance_delivery', {
    truncateBeforeEach: false,
  });
  const sessions = createSessionHttp(suite);
  const sockets: ClientSocket[] = [];
  const extraInstances: RealtimeInstance[] = [];
  let a: RealtimeInstance;
  let b: RealtimeInstance;
  let admin: PrismaClient;
  let accountSeq = 0;

  beforeAll(async () => {
    a = await startInstance('rt-delivery-a');
    b = await startInstance('rt-delivery-b');
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  }, 60_000);

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.disconnect();
    for (const instance of extraInstances.splice(0)) await instance.app.close();
  });

  afterAll(async () => {
    await admin?.$disconnect();
    await a?.app.close();
    await b?.app.close();
  });

  async function member() {
    accountSeq += 1;
    const email = `realtime-delivery-${accountSeq}@kangwon.ac.kr`;
    const account = await sessions.createAccount(email);
    const session = await sessions.signIn(email);
    return { id: account.id, accessToken: session.accessToken };
  }

  async function ticket(instance: RealtimeInstance, accessToken: string) {
    const response = await request(instance.app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/realtime/tickets')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return realtimeTicketResponseSchema.parse(response.body).ticket;
  }

  function open(
    instance: RealtimeInstance,
    ticketValue: string,
    namespace: string = NOTIFICATION_REALTIME_NAMESPACE,
  ) {
    const socket = io(`${instance.url}${namespace}`, {
      transports: ['websocket'],
      auth: { ticket: ticketValue },
      extraHeaders: { Origin: ORIGIN },
      reconnection: false,
      forceNew: true,
    });
    sockets.push(socket);
    return socket;
  }

  /** Connects and waits until the server counted the socket, which it does after the user room join. */
  async function connect(instance: RealtimeInstance, user: { accessToken: string }) {
    return connectWith(instance, await ticket(instance, user.accessToken));
  }

  async function connectWith(instance: RealtimeInstance, ticketValue: string) {
    const before = instance.metrics().totalConnections;
    const socket = open(instance, ticketValue);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    await vi.waitFor(() => expect(instance.metrics().totalConnections).toBe(before + 1));
    return socket;
  }

  function received(socket: ClientSocket, eventName = EVENT) {
    const payloads: unknown[] = [];
    socket.on(eventName, (payload: unknown) => payloads.push(payload));
    return payloads;
  }

  it('refuses the /chat namespace while chat is closed and leaves the ticket for a registered namespace', async () => {
    const alice = await member();
    const unused = await ticket(a, alice.accessToken);
    const before = a.metrics().totalConnections;
    const chat = open(a, unused, CHAT_REALTIME_NAMESPACE);
    const outcome = await new Promise<string>((resolve) => {
      chat.once('connect', () => resolve('connected'));
      chat.once('connect_error', (error) => resolve(error.message));
    });

    expect(outcome).toBe('Invalid namespace');
    expect(a.metrics().totalConnections).toBe(before);
    // A ticket admits one connection, so this one was not consumed by the refused attempt.
    expect((await connectWith(a, unused)).connected).toBe(true);
  });

  it('a user room event published on one instance reaches every socket of that user on both, and no other user (FN-08, FN-09, FN-15)', async () => {
    const alice = await member();
    const bob = await member();
    const aliceOnA = received(await connect(a, alice));
    const aliceOnB = received(await connect(b, alice));
    const bobOnB = received(await connect(b, bob));

    a.publish(alice.id, { from: 'a' });
    await vi.waitFor(() => {
      expect(aliceOnA).toEqual([{ from: 'a' }]);
      expect(aliceOnB).toEqual([{ from: 'a' }]);
    });
    b.publish(alice.id, { from: 'b' });
    await vi.waitFor(() => expect(aliceOnA).toEqual([{ from: 'a' }, { from: 'b' }]));

    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    expect(aliceOnB).toEqual([{ from: 'a' }, { from: 'b' }]);
    expect(bobOnB).toEqual([]);
  });

  it('a payload whose JSON is over 5000 bytes and a binary payload reach the other instance through sealed attachment rows', async () => {
    const carol = await member();
    const carolSocket = await connect(b, carol);
    const carolOnB = received(carolSocket);
    const binaries = received(carolSocket, `${EVENT}.binary`);
    // Over the 5000-byte boundary and under the old 8000-byte one.
    const large = { text: `attachment-marker-${'x'.repeat(6_000)}` };
    const binary = Buffer.from([0, 1, 2, 250, 251, 252]);

    a.publish(carol.id, large);
    a.publish(carol.id, binary, `${EVENT}.binary`);

    await vi.waitFor(() => expect(carolOnB).toEqual([large]));
    await vi.waitFor(() => expect(binaries).toHaveLength(1));
    expect(Buffer.from(binaries[0] as ArrayBuffer)).toEqual(binary);
    // The sending instance wrote both as attachments; only the row id went through NOTIFY. A role that reads the
    // table sees sealed bytes, not the event.
    const rows = await admin.socketIoAttachment.findMany({ select: { payload: true } });
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      expect(Buffer.from(row.payload).includes('attachment-marker')).toBe(false);
      expect(Buffer.from(row.payload).includes(binary)).toBe(false);
    }
  });

  it('an adapter message that is not sealed for the adapter channel opens no room, on another channel or on the adapter channel itself', async () => {
    const dave = await member();
    const daveOnB = received(await connect(b, dave), 'realtime.forged');
    const listen = b.app.get<RealtimeListenPort>(REALTIME_LISTEN_PORT);
    const otherChannel = listen.channelName('realtime_probe');
    const adapterChannel = `${listen.channelName(REALTIME_ADAPTER_CHANNEL_BASE)}#${NOTIFICATION_REALTIME_NAMESPACE}`;
    const otherSubscriber = vi.fn();
    await listen.subscribe(otherChannel, { onNotification: otherSubscriber });
    const forged = JSON.stringify({
      uid: 'forged-node',
      type: MessageType.BROADCAST,
      nsp: NOTIFICATION_REALTIME_NAMESPACE,
      data: {
        packet: {
          type: 2,
          nsp: NOTIFICATION_REALTIME_NAMESPACE,
          data: ['realtime.forged', { forged: true }],
        },
        opts: { rooms: [realtimeUserRoom(dave.id)], except: [], flags: {} },
      },
    });
    const seal = new RealtimeAdapterMessageSeal(DEFAULT_REALTIME_ADAPTER_MESSAGE_KEY_BASE64);
    const rejectedBefore = b.metrics().adapterMessageRejections.notification ?? 0;

    // Another channel, even sealed: the adapter client never gets it.
    await admin.$executeRaw`SELECT pg_notify(${otherChannel}, ${forged})`;
    await admin.$executeRaw`SELECT pg_notify(${otherChannel}, ${seal.sealText(otherChannel, forged)})`;
    await vi.waitFor(() => expect(otherSubscriber).toHaveBeenCalledTimes(2));
    // The adapter channel itself, as any role in the database can send: plaintext, and sealed for another channel.
    await admin.$executeRaw`SELECT pg_notify(${adapterChannel}, ${forged})`;
    await admin.$executeRaw`SELECT pg_notify(${adapterChannel}, ${seal.sealText(otherChannel, forged)})`;
    await vi.waitFor(() =>
      expect(b.metrics().adapterMessageRejections.notification).toBe(rejectedBefore + 2),
    );
    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    expect(daveOnB).toEqual([]);

    // Positive control: the same message sealed for the adapter channel is a broadcast.
    await admin.$executeRaw`SELECT pg_notify(${adapterChannel}, ${seal.sealText(adapterChannel, forged)})`;
    await vi.waitFor(() => expect(daveOnB).toEqual([{ forged: true }]));
  });

  it('what a listener of the adapter channel receives is sealed, not the event', async () => {
    const grace = await member();
    const graceOnB = received(await connect(b, grace));
    const listen = b.app.get<RealtimeListenPort>(REALTIME_LISTEN_PORT);
    const adapterChannel = `${listen.channelName(REALTIME_ADAPTER_CHANNEL_BASE)}#${NOTIFICATION_REALTIME_NAMESPACE}`;
    const raw: string[] = [];
    await listen.subscribe(adapterChannel, { onNotification: (payload) => raw.push(payload) });

    a.publish(grace.id, { marker: 'notify-marker' });

    await vi.waitFor(() => expect(graceOnB).toEqual([{ marker: 'notify-marker' }]));
    expect(raw.length).toBeGreaterThan(0);
    for (const payload of raw) {
      expect(payload.startsWith('v1.')).toBe(true);
      expect(payload).not.toContain('notify-marker');
      expect(payload).not.toContain(grace.id);
    }
  });

  it('after its LISTEN backend is killed the instance reconnects, listens every channel again, calls onReconnected and delivers again', async () => {
    const erin = await member();
    const erinOnB = received(await connect(b, erin));
    const listen = b.app.get<RealtimeListenPort>(REALTIME_LISTEN_PORT);
    const probeChannel = listen.channelName('realtime_reconnect_probe');
    const probe = { onNotification: vi.fn(), onReconnected: vi.fn() };
    await listen.subscribe(probeChannel, probe);
    const lossesBefore = b.metrics().listenConnectionLosses;

    const killed = await admin.$queryRaw<{ pid: number }[]>`
      SELECT pid FROM pg_stat_activity WHERE application_name = ${`${b.applicationName}-listen`}
    `;
    expect(killed).toHaveLength(1);
    await admin.$queryRaw`SELECT pg_terminate_backend(${killed[0]!.pid}::int)`;

    await vi.waitFor(() => expect(b.metrics().listenConnectionLosses).toBe(lossesBefore + 1));
    await vi.waitFor(() => expect(probe.onReconnected).toHaveBeenCalledOnce(), { timeout: 10_000 });
    expect(b.metrics().listenConnected).toBe(true);
    const after = await admin.$queryRaw<{ pid: number }[]>`
      SELECT pid FROM pg_stat_activity WHERE application_name = ${`${b.applicationName}-listen`}
    `;
    expect(after).toHaveLength(1);
    expect(after[0]!.pid).not.toBe(killed[0]!.pid);

    await admin.$executeRaw`SELECT pg_notify(${probeChannel}, 'after')`;
    await vi.waitFor(() => expect(probe.onNotification).toHaveBeenCalledWith('after'));
    a.publish(erin.id, { after: 'reconnect' });
    await vi.waitFor(() => expect(erinOnB).toEqual([{ after: 'reconnect' }]));
    // The process and the HTTP side lived through the client error.
    await ticket(b, erin.accessToken);
  });

  it('one IP that connects again and again is refused before auth, and the refused ticket stays unused (FN-14)', async () => {
    const frank = await member();
    const limited = await startInstance('rt-delivery-limited', {
      REALTIME_WS_CONNECT_IP_LIMIT: '2',
    });
    extraInstances.push(limited);
    await connect(limited, frank);
    await connect(limited, frank);
    const refusedTicket = await ticket(limited, frank.accessToken);

    const refused = open(limited, refusedTicket);
    const error = await new Promise<Error>((resolve) => refused.once('connect_error', resolve));

    expect(error.message).toBe('websocket error');
    expect(limited.metrics().rateLimitRejections).toMatchObject({ 'realtime:handshake:ip': 1 });
    expect(limited.metrics().totalConnections).toBe(2);
    expect(await admin.authRealtimeTicket.count({ where: { userId: frank.id } })).toBe(1);
  });

  it('each instance holds exactly one LISTEN connection, on the runtime role and named apart from its pool', async () => {
    const runtimeUser = new URL(process.env.DATABASE_URL ?? '').username;
    const rows = await admin.$queryRaw<
      { applicationName: string; userName: string; connections: number }[]
    >`
      SELECT application_name AS "applicationName", usename AS "userName", count(*)::int AS connections
      FROM pg_stat_activity
      WHERE application_name = ANY(${[`${a.applicationName}-listen`, `${b.applicationName}-listen`]})
      GROUP BY application_name, usename
      ORDER BY application_name
    `;

    expect(rows).toEqual([
      { applicationName: `${a.applicationName}-listen`, userName: runtimeUser, connections: 1 },
      { applicationName: `${b.applicationName}-listen`, userName: runtimeUser, connections: 1 },
    ]);
  });
});
