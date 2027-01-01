import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { SesEmailSenderError } from '#platform/mail/ses-email-error.js';
import type { NotificationEnforcementMailMeasure } from '../application/ports/notification-enforcement-mail.port.js';
import { NotificationEnforcementMails } from './notification-enforcement-mails.js';
import { NotificationAppealMails } from './notification-appeal-mails.js';
import {
  NOTIFICATION_MAIL_BATCH_SIZE,
  NOTIFICATION_MAIL_MAX_ATTEMPTS,
  NotificationMailDispatcherService,
  retryDelayMs,
} from './notification-mail-dispatcher.service.js';
import type { NotificationMailMessage } from './notification-mail-sender.js';

const now = new Date('2026-12-23T01:00:00.000Z');
const ADDRESS = 'member@example.com';

type Claimed = { id: string; notificationId: string; createdAt: Date; sendAttempts: number };

function claimedRow(overrides: Partial<Claimed> = {}): Claimed {
  return {
    id: 'mail-1',
    notificationId: 'notification-1',
    createdAt: now,
    sendAttempts: 1,
    ...overrides,
  };
}

function createFixture(
  options: {
    claimed?: Claimed[];
    account?: { email: string } | null;
    appealGoes?: boolean;
    measure?: NotificationEnforcementMailMeasure | null;
    record?: Record<string, unknown> | null;
    dispatcherEnabled?: boolean;
    claimLeaseMs?: number;
  } = {},
) {
  const prisma = {
    getDatabaseNow: vi.fn().mockResolvedValue(now),
    $queryRawTyped: vi.fn().mockResolvedValue(options.claimed ?? [claimedRow()]),
    userNotification: {
      findUnique: vi.fn().mockResolvedValue(
        options.record === undefined
          ? {
              kind: 'SUPPORT_APPEAL_RESOLVED',
              recipientUserId: 'member-1',
              targetType: 'SUPPORT_TICKET',
              targetId: 'ticket-1',
              payload: { outcome: 'UPHELD', occurredAt: now.toISOString() },
            }
          : options.record,
      ),
    },
    userAccount: {
      findFirst: vi
        .fn()
        .mockResolvedValue(options.account === undefined ? { email: ADDRESS } : options.account),
    },
    notificationMailOutboxEvent: {
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const send = vi.fn((_message: NotificationMailMessage) =>
    Promise.resolve({ providerMessageId: 'provider-1' }),
  );
  const appealMails = new NotificationAppealMails();
  appealMails.register(() => Promise.resolve(options.appealGoes ?? true));
  const enforcementMails = new NotificationEnforcementMails();
  const readMeasure = vi.fn(() => Promise.resolve(options.measure ?? null));
  enforcementMails.registerEnforcementMailMeasure(readMeasure);
  const domainMetrics = { incrementCounter: vi.fn(), setGauge: vi.fn(), observeHistogram: vi.fn() };
  const backgroundJobMetrics = { recordSucceeded: vi.fn(), recordFailed: vi.fn() };
  const dispatcher = new NotificationMailDispatcherService(
    prisma as never,
    { send },
    appealMails,
    enforcementMails,
    {
      dispatcherEnabled: options.dispatcherEnabled ?? false,
      dispatcherIntervalMs: 20_000,
      dispatcherClaimLeaseMs: options.claimLeaseMs ?? 30_000,
    },
    { canStart: () => true, track: () => undefined, join: () => undefined } as never,
    domainMetrics,
    backgroundJobMetrics as never,
  );
  return { dispatcher, prisma, send, readMeasure, domainMetrics, backgroundJobMetrics };
}

describe('NotificationMailDispatcherService', () => {
  let logged: Mock<(message: unknown) => void>;

  beforeEach(() => {
    logged = vi.fn<(message: unknown) => void>();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(logged);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(logged);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('지금 주소로 결과가 나왔다는 문장과 link를 보낸 뒤 대기열 행을 지운다', async () => {
    const { dispatcher, prisma, send, domainMetrics } = createFixture();

    await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({ claimed: 1, accepted: 1 });

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toMatchObject({
      toEmail: ADDRESS,
      kind: 'SUPPORT_APPEAL_RESOLVED',
      correlationId: 'mail-1',
      mail: { subject: '[돔두리] 이의 신청 결과를 안내해 드립니다' },
    });
    expect(prisma.notificationMailOutboxEvent.deleteMany).toHaveBeenCalledWith({
      where: { id: 'mail-1' },
    });
    expect(domainMetrics.incrementCounter).toHaveBeenCalledWith({
      name: 'api_notification_mail_dispatch_total',
      labels: { outcome: 'accepted' },
    });
  });

  it.each([
    ['이용 정지·영구정지에 대한 이의가 아니면', { appealGoes: false }],
    [
      '앞 판이 쌓아 둔 답변 메일이면',
      {
        record: {
          kind: 'SUPPORT_TICKET_REPLIED',
          recipientUserId: 'member-1',
          targetType: 'SUPPORT_TICKET',
          targetId: 'ticket-1',
          payload: { status: 'WAITING_USER', occurredAt: now.toISOString() },
        },
      },
    ],
    ['탈퇴했거나 합성 계정이라 주소가 없으면', { account: null }],
    ['알림이 지워졌으면', { record: null }],
  ])('%s 보내지 않고 행을 지운다', async (_name, options) => {
    const { dispatcher, prisma, send } = createFixture(options);

    await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({ skipped: 1, accepted: 0 });

    expect(send).not.toHaveBeenCalled();
    expect(prisma.notificationMailOutboxEvent.deleteMany).toHaveBeenCalledTimes(1);
  });

  describe('이용 정지 고지', () => {
    const record = {
      kind: 'ENFORCEMENT_APPLIED',
      recipientUserId: 'member-1',
      targetType: 'ENFORCEMENT',
      targetId: 'sanction.sanction-1',
      payload: { enforcement: 'SUSPENSION', reason: 'THREAT', occurredAt: now.toISOString() },
    };

    it('보내기 직전에 읽은 종류와 끝 시각을 담고, 이유와 조치 id는 담지 않는다', async () => {
      const { dispatcher, send, readMeasure } = createFixture({
        record,
        measure: { kind: 'SUSPENSION', until: new Date('2027-01-15T06:00:00.000Z') },
      });

      await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({ accepted: 1 });

      expect(readMeasure).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        { recipientUserId: 'member-1', enforcementNoticeId: 'sanction.sanction-1' },
        now,
      );
      const { mail } = send.mock.calls[0]![0];
      expect(mail.subject).toBe('[돔두리] 계정 이용이 정지되었습니다');
      expect(mail.text).toContain('2027년 1월 15일 오후 3:00까지');
      for (const hidden of ['THREAT', '협박', 'sanction-1']) {
        expect(JSON.stringify(mail)).not.toContain(hidden);
      }
    });

    it('그 조치가 취소됐거나 끝났으면 보내지 않고 행을 지운다', async () => {
      const { dispatcher, prisma, send } = createFixture({ record, measure: null });

      await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({ skipped: 1, accepted: 0 });

      expect(send).not.toHaveBeenCalled();
      expect(prisma.notificationMailOutboxEvent.deleteMany).toHaveBeenCalledTimes(1);
    });
  });

  it('발송이 실패하면 행을 남기고 간격을 늘려 다시 시도한다', async () => {
    const { dispatcher, prisma, send } = createFixture({
      claimed: [claimedRow({ sendAttempts: 3 })],
    });
    send.mockRejectedValueOnce(new SesEmailSenderError('THROTTLED'));

    await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({ failed: 1 });

    expect(prisma.notificationMailOutboxEvent.deleteMany).not.toHaveBeenCalled();
    expect(prisma.notificationMailOutboxEvent.updateMany).toHaveBeenCalledWith({
      where: { id: 'mail-1' },
      data: {
        availableAt: new Date(now.getTime() + 4 * 60_000),
        lockedAt: null,
        lockedBy: null,
      },
    });
  });

  it('시도 상한에서 실패하면 행을 지우고 실패 수만 남긴다', async () => {
    const { dispatcher, prisma, send, domainMetrics } = createFixture({
      claimed: [claimedRow({ sendAttempts: NOTIFICATION_MAIL_MAX_ATTEMPTS })],
    });
    send.mockRejectedValueOnce(new Error('boom'));

    await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({ abandoned: 1, failed: 0 });

    expect(prisma.notificationMailOutboxEvent.deleteMany).toHaveBeenCalledTimes(1);
    expect(prisma.notificationMailOutboxEvent.updateMany).not.toHaveBeenCalled();
    expect(domainMetrics.incrementCounter).toHaveBeenCalledWith({
      name: 'api_notification_mail_dispatch_total',
      labels: { outcome: 'abandoned' },
    });
  });

  it('재시도 간격은 1분에서 두 배씩 늘고 1시간을 넘지 않는다', () => {
    expect([1, 2, 3, 6, 7, 20].map((attempts) => retryDelayMs(attempts) / 60_000)).toEqual([
      1, 2, 4, 32, 60, 60,
    ]);
  });

  it('응답이 없으면 묶음이 lease 안에 끝나도록 기다림을 끊고 다시 시도로 돌린다', async () => {
    vi.useFakeTimers({ now });
    const { dispatcher, send } = createFixture({ claimLeaseMs: 6_000 });
    send.mockReturnValueOnce(new Promise(() => undefined));

    const dispatched = dispatcher.dispatchOnce(now);
    await vi.advanceTimersByTimeAsync(6_000 / (NOTIFICATION_MAIL_BATCH_SIZE + 1));

    await expect(dispatched).resolves.toMatchObject({ failed: 1 });
    expect(JSON.stringify(logged.mock.calls)).toContain('category=TIMEOUT');
  });

  it.each([
    [30_000, 5_000],
    [60_000, 5_000],
    [6_000, 1_000],
  ])('lease가 %ims면 %ims까지 기다리고, 지나면 1분 뒤로 미룬다', async (claimLeaseMs, limitMs) => {
    vi.useFakeTimers({ now });
    const { dispatcher, prisma, send } = createFixture({ claimLeaseMs });
    send.mockReturnValueOnce(new Promise(() => undefined));

    const dispatched = dispatcher.dispatchOnce(now);
    await vi.advanceTimersByTimeAsync(limitMs - 1);
    expect(prisma.notificationMailOutboxEvent.updateMany).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    await expect(dispatched).resolves.toMatchObject({ failed: 1 });
    expect(prisma.notificationMailOutboxEvent.deleteMany).not.toHaveBeenCalled();
    expect(prisma.notificationMailOutboxEvent.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'mail-1' },
      data: { availableAt: new Date(now.getTime() + 60_000), lockedAt: null, lockedBy: null },
    });
  });

  it('시간이 지나면 발송을 끊고, 다음 차례에 같은 행을 새 신호로 다시 보낸 뒤 지운다', async () => {
    vi.useFakeTimers({ now });
    const { dispatcher, prisma, send } = createFixture();
    const cut = vi.fn();
    send.mockImplementationOnce(
      ({ abortSignal }) =>
        new Promise((_resolve, reject) => {
          abortSignal?.addEventListener('abort', () => {
            cut();
            reject(new SesEmailSenderError('TRANSIENT'));
          });
        }),
    );

    const first = dispatcher.dispatchOnce(now);
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(first).resolves.toMatchObject({ failed: 1 });
    expect(cut).toHaveBeenCalledOnce();
    expect(prisma.notificationMailOutboxEvent.deleteMany).not.toHaveBeenCalled();
    expect(JSON.stringify(logged.mock.calls)).toContain('category=TIMEOUT');

    prisma.$queryRawTyped.mockResolvedValueOnce([claimedRow({ sendAttempts: 2 })]);
    await expect(dispatcher.dispatchOnce(now)).resolves.toMatchObject({ accepted: 1 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![0]).toMatchObject({ correlationId: 'mail-1' });
    expect(send.mock.calls[1]![0].abortSignal?.aborted).toBe(false);
    expect(prisma.notificationMailOutboxEvent.deleteMany).toHaveBeenCalledOnce();
  });

  it('한 메일의 실패가 다음 메일을 막지 않는다', async () => {
    const { dispatcher, send } = createFixture({
      claimed: [claimedRow(), claimedRow({ id: 'mail-2', notificationId: 'notification-2' })],
    });
    send.mockRejectedValueOnce(new Error('boom'));

    await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({ failed: 1, accepted: 1 });
  });

  it('보낸 뒤 행을 지우지 못하면 발송 실패로 세지 않고 오류를 올린다', async () => {
    const { dispatcher, prisma, domainMetrics } = createFixture();
    prisma.notificationMailOutboxEvent.deleteMany.mockRejectedValueOnce(new Error('db down'));

    await expect(dispatcher.dispatchOnce()).rejects.toThrow('db down');

    expect(prisma.notificationMailOutboxEvent.updateMany).not.toHaveBeenCalled();
    expect(domainMetrics.incrementCounter).not.toHaveBeenCalled();
  });

  it('log에 주소·제목·본문·오류 문구를 남기지 않는다', async () => {
    const success = createFixture();
    await success.dispatcher.dispatchOnce();
    const failure = createFixture();
    failure.send.mockRejectedValueOnce(new Error(`rejected ${ADDRESS}`));
    await failure.dispatcher.dispatchOnce();

    const lines = JSON.stringify(logged.mock.calls);
    expect(lines).toContain('providerMessageId=provider-1');
    expect(lines).toContain('send failed eventId=mail-1 attempts=1');
    for (const hidden of [ADDRESS, '이의', 'ticket-1', 'member-1', 'rejected']) {
      expect(lines).not.toContain(hidden);
    }
  });

  it('주기마다 묶음 하나만 보내고 작업 결과를 기록한다', async () => {
    vi.useFakeTimers({ now });
    const { dispatcher, prisma, backgroundJobMetrics } = createFixture({ dispatcherEnabled: true });
    // A full batch leaves more waiting. The rest goes with the next interval, which bounds the send rate.
    prisma.$queryRawTyped.mockResolvedValue(
      Array.from({ length: NOTIFICATION_MAIL_BATCH_SIZE }, (_, index) =>
        claimedRow({ id: `mail-${index}` }),
      ),
    );

    dispatcher.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(20_000);

    expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(1);
    expect(backgroundJobMetrics.recordSucceeded).toHaveBeenCalledWith(
      'notification_mail_dispatcher',
    );

    await vi.advanceTimersByTimeAsync(20_000);
    expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(2);

    dispatcher.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(2);
  });

  it('dispatcher를 끄면 주기 작업을 시작하지 않는다', async () => {
    vi.useFakeTimers({ now });
    const { dispatcher, prisma } = createFixture({ dispatcherEnabled: false });

    dispatcher.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(prisma.$queryRawTyped).not.toHaveBeenCalled();
  });
});
