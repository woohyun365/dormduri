import type { INestApplication } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { notificationCreatedEventSchema } from '@repo/notifications-contract';
import { notificationSourceEventKeys } from '@repo/notifications-data-access';
import { realtimeTicketResponseSchema } from '@repo/shared/realtime';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import {
  NOTIFICATION_WRITER,
  type NotificationWriterPort,
} from '../../../src/notifications/application/ports/notification-writer.port.js';
import { notificationOutboxChannel } from '../../../src/notifications/outbox/notification-outbox-signal.js';
import {
  NOTIFICATION_REALTIME_EVENT_NAME,
  NOTIFICATION_REALTIME_NAMESPACE,
} from '../../../src/notifications/realtime/notification-realtime.constants.js';
import { createHttpAdapter } from '../../../src/platform/http/http-adapter.js';
import type { PrismaService } from '../../../src/platform/database/prisma.service.js';
import {
  REALTIME_LISTEN_PORT,
  type RealtimeListenPort,
} from '../../../src/realtime/listen/realtime-listen.port.js';
import { RealtimeMetricsService } from '../../../src/realtime/observability/realtime.metrics.js';
import realtimePlatformConfig from '../../../src/realtime/realtime-platform.config.js';
import { RealtimeClusterAdapterService } from '../../../src/realtime/transport/realtime-cluster-adapter.service.js';
import { RealtimeIoAdapter } from '../../../src/realtime/transport/realtime-io.adapter.js';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import { createSessionHttp } from '../auth/session-http.fixture.js';

const ORIGIN = 'https://realtime.example';
const QUIET_MS = 400;
/** Far below the 20 second safety net, so a delivery in this time came from the signal. */
const WAKE_TIMEOUT_MS = 5_000;

/**
 * Notification outbox wake: the writer runs in one API instance and the dispatcher in another on the same database.
 * The dispatcher keeps its default safety net interval. Coverage: transaction-rollback, security-boundary.
 */
describe('Notification outbox wake and delivery', () => {
  beforeAll(() => {
    vi.stubEnv('DATABASE_POOL_MAX', '1');
  });
  const suite = useIntegrationTestSuite('notification_outbox_wake', { truncateBeforeEach: false });
  const sessions = createSessionHttp(suite);
  const sockets: ClientSocket[] = [];
  let dispatcherApp: INestApplication;
  let accountSeq = 0;

  beforeAll(async () => {
    vi.stubEnv('NOTIFICATION_DISPATCHER_ENABLED', 'true');
    vi.stubEnv('REALTIME_ALLOWED_ORIGINS', ORIGIN);
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
      dispatcherApp = moduleRef.createNestApplication(createHttpAdapter(false), { logger: false });
      dispatcherApp.useWebSocketAdapter(
        new RealtimeIoAdapter(
          dispatcherApp,
          dispatcherApp.get<ConfigType<typeof realtimePlatformConfig>>(realtimePlatformConfig.KEY),
          dispatcherApp.get(RealtimeMetricsService),
          dispatcherApp.get(RealtimeClusterAdapterService),
        ),
      );
      await dispatcherApp.listen(0, '127.0.0.1');
    } finally {
      vi.unstubAllEnvs();
    }
    await vi.waitFor(() => expect(realtimeMetrics().listenConnected).toBe(true), WAKE_TIMEOUT_MS);
  }, 60_000);

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    await dispatcherApp?.close();
  });

  function realtimeMetrics() {
    return dispatcherApp.get(RealtimeMetricsService).snapshot();
  }

  async function member() {
    accountSeq += 1;
    const email = `notification-wake-${accountSeq}@kangwon.ac.kr`;
    const account = await sessions.createAccount(email);
    const session = await sessions.signIn(email);
    return { id: account.id, accessToken: session.accessToken };
  }

  async function connect(user: { accessToken: string }) {
    const response = await request(dispatcherApp.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/realtime/tickets')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(201);
    const before = realtimeMetrics().totalConnections;
    const socket = io(`${await dispatcherApp.getUrl()}${NOTIFICATION_REALTIME_NAMESPACE}`, {
      transports: ['websocket'],
      auth: { ticket: realtimeTicketResponseSchema.parse(response.body).ticket },
      extraHeaders: { Origin: ORIGIN },
      reconnection: false,
      forceNew: true,
    });
    sockets.push(socket);
    const events: unknown[] = [];
    socket.on(NOTIFICATION_REALTIME_EVENT_NAME, (event: unknown) => events.push(event));
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    // The server counts the socket after it joined the user room.
    await vi.waitFor(() => expect(realtimeMetrics().totalConnections).toBe(before + 1));
    return events;
  }

  function append(
    tx: Parameters<NotificationWriterPort['appendNotification']>[0],
    input: { recipientUserId: string; actorUserId: string; threadId: string; occurredAt: Date },
  ) {
    return suite.app
      .get<NotificationWriterPort>(NOTIFICATION_WRITER, { strict: false })
      .appendNotification(tx, {
        recipientUserId: input.recipientUserId,
        sender: { type: 'USER', userId: input.actorUserId },
        kind: 'CHAT_THREAD_CREATED',
        sourceEventKey: notificationSourceEventKeys.chatThreadCreated(input.threadId),
        targetId: input.threadId,
        payload: { occurredAt: input.occurredAt.toISOString() },
        occurredAt: input.occurredAt,
      });
  }

  it('a committed notification reaches only its recipient on another instance without waiting for the safety net (FN-01, FN-15)', async () => {
    const recipient = await member();
    const actor = await member();
    const recipientEvents = await connect(recipient);
    const actorEvents = await connect(actor);
    const occurredAt = await suite.prisma.getDatabaseNow();

    const { notificationId } = await suite.prisma.$transaction((tx) =>
      append(tx, {
        recipientUserId: recipient.id,
        actorUserId: actor.id,
        threadId: 'thread-delivered',
        occurredAt,
      }),
    );

    await vi.waitFor(() => expect(recipientEvents).toHaveLength(1), WAKE_TIMEOUT_MS);
    expect(
      notificationCreatedEventSchema.parse(recipientEvents[0]).payload.notification,
    ).toMatchObject({
      id: notificationId,
      target: { type: 'CHAT_THREAD', id: 'thread-delivered' },
    });
    // A published event leaves no outbox row (notification-inbox.md NI-R15).
    await vi.waitFor(async () =>
      expect(
        await suite.prisma.notificationOutboxEvent.findFirst({ where: { notificationId } }),
      ).toBeNull(),
    );
    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    expect(recipientEvents).toHaveLength(1);
    expect(actorEvents).toEqual([]);
  });

  it('a rolled back transaction sends no signal and a committed one sends one', async () => {
    const recipient = await member();
    const actor = await member();
    const listen = dispatcherApp.get<RealtimeListenPort>(REALTIME_LISTEN_PORT, { strict: false });
    const onNotification = vi.fn();
    await listen.subscribe(notificationOutboxChannel(listen), { onNotification });
    const input = {
      recipientUserId: recipient.id,
      actorUserId: actor.id,
      occurredAt: await suite.prisma.getDatabaseNow(),
    };
    const run = (prisma: PrismaService, threadId: string, fail: boolean) =>
      prisma.$transaction(async (tx) => {
        await append(tx, { ...input, threadId });
        if (fail) throw new Error('rolled back on purpose');
      });

    await expect(run(suite.prisma, 'thread-rolled-back', true)).rejects.toThrow('on purpose');
    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    expect(onNotification).not.toHaveBeenCalled();

    await run(suite.prisma, 'thread-committed', false);
    await vi.waitFor(() => expect(onNotification).toHaveBeenCalled(), WAKE_TIMEOUT_MS);
    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    expect(onNotification.mock.calls).toEqual([['wake']]);
  });
});
