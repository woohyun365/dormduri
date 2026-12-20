import type { INestApplication } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { PrismaClient } from '@repo/database/client';
import { realtimeTicketResponseSchema } from '@repo/shared/realtime';
import { MessageType } from 'socket.io-adapter';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { CHAT_REALTIME_NAMESPACE } from '../../../src/chat/realtime/chat-realtime.constants.js';
import { ChatRealtimePublisher } from '../../../src/chat/realtime/chat-realtime-publisher.js';
import { createHttpAdapter } from '../../../src/platform/http/http-adapter.js';
import {
  REALTIME_LISTEN_PORT,
  type RealtimeListenPort,
} from '../../../src/realtime/listen/realtime-listen.port.js';
import { RealtimeMetricsService } from '../../../src/realtime/observability/realtime.metrics.js';
import realtimePlatformConfig from '../../../src/realtime/realtime-platform.config.js';
import { realtimeUserRoom } from '../../../src/realtime/realtime.constants.js';
import {
  REALTIME_ADAPTER_CHANNEL_BASE,
  RealtimeClusterAdapterService,
} from '../../../src/realtime/transport/realtime-cluster-adapter.service.js';
import { RealtimeIoAdapter } from '../../../src/realtime/transport/realtime-io.adapter.js';
import { createIntegrationAdminPrisma } from '../_support/integration-db.js';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import { createSessionHttp } from '../auth/session-http.fixture.js';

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

// Each test instance takes a small pool: the suite app and up to three instances share the runtime role's CONNECTION
// LIMIT with the other integration workers, and delivery needs few queries.
const ENV = {
  DATABASE_POOL_MAX: '2',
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
    const publisher = app.get(ChatRealtimePublisher, { strict: false });
    await vi.waitFor(() => expect(metrics.snapshot().listenConnected).toBe(true), {
      timeout: 5_000,
    });
    return {
      app,
      url: await app.getUrl(),
      applicationName,
      publish: (userId, payload, eventName = EVENT) =>
        publisher.publishToUserRoom({ userId, eventName, payload }),
      metrics: () => metrics.snapshot(),
    };
  } finally {
    vi.unstubAllEnvs();
  }
}

/**
 * Socket.IO adapter delivery across two API instances on one database (realtime platform plan D-RT4·D-RT5, FN-08·
 * FN-09·FN-14·FN-15). Coverage: security-boundary, concurrency-race.
 */
describe('Realtime delivery across two API instances', () => {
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

  function open(instance: RealtimeInstance, ticketValue: string) {
    const socket = io(`${instance.url}${CHAT_REALTIME_NAMESPACE}`, {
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
    const before = instance.metrics().totalConnections;
    const socket = open(instance, await ticket(instance, user.accessToken));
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

  it('a payload over 8000 bytes and a binary payload reach the other instance through the attachment table', async () => {
    const carol = await member();
    const carolSocket = await connect(b, carol);
    const carolOnB = received(carolSocket);
    const binaries = received(carolSocket, `${EVENT}.binary`);
    const large = { text: 'x'.repeat(9_000) };
    const binary = Buffer.from([0, 1, 2, 250, 251, 252]);

    a.publish(carol.id, large);
    a.publish(carol.id, binary, `${EVENT}.binary`);

    await vi.waitFor(() => expect(carolOnB).toEqual([large]));
    await vi.waitFor(() => expect(binaries).toHaveLength(1));
    expect(Buffer.from(binaries[0] as ArrayBuffer)).toEqual(binary);
    // The sending instance wrote both as attachments; only the row id went through NOTIFY.
    expect(await admin.socketIoAttachment.count()).toBeGreaterThanOrEqual(2);
  });

  it('the adapter client gets adapter channels only: an adapter-shaped NOTIFY on another channel opens no room', async () => {
    const dave = await member();
    const daveOnB = received(await connect(b, dave), 'realtime.forged');
    const listen = b.app.get<RealtimeListenPort>(REALTIME_LISTEN_PORT);
    const otherChannel = listen.channelName('realtime_probe');
    const otherSubscriber = vi.fn();
    await listen.subscribe(otherChannel, { onNotification: otherSubscriber });
    const forged = JSON.stringify({
      uid: 'forged-node',
      type: MessageType.BROADCAST,
      nsp: CHAT_REALTIME_NAMESPACE,
      data: {
        packet: {
          type: 2,
          nsp: CHAT_REALTIME_NAMESPACE,
          data: ['realtime.forged', { forged: true }],
        },
        opts: { rooms: [realtimeUserRoom(dave.id)], except: [], flags: {} },
      },
    });

    await admin.$executeRaw`SELECT pg_notify(${otherChannel}, ${forged})`;
    await vi.waitFor(() => expect(otherSubscriber).toHaveBeenCalledWith(forged));
    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    expect(daveOnB).toEqual([]);

    // Positive control: the same message on the adapter channel is a broadcast.
    const adapterChannel = `${listen.channelName(REALTIME_ADAPTER_CHANNEL_BASE)}#${CHAT_REALTIME_NAMESPACE}`;
    await admin.$executeRaw`SELECT pg_notify(${adapterChannel}, ${forged})`;
    await vi.waitFor(() => expect(daveOnB).toEqual([{ forged: true }]));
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
