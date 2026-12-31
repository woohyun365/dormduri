import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { SesEmailSenderError, toSesEmailSenderError } from '#platform/mail/ses-email-error.js';
import {
  AuthMailDispatcherService,
  SHUTDOWN_SEND_DRAIN_TIMEOUT_MS,
} from './auth-mail-dispatcher.service.js';

const now = new Date('2026-07-30T00:00:00.000Z');
const event = {
  id: 'mail-1',
  mailKind: 'PASSWORD_RESET_VERIFICATION',
  verificationCodeId: 'code-1',
  targetUserId: 'user-1',
  purpose: 'RESET_PASSWORD',
  payloadCiphertext: new Uint8Array([1]),
  payloadIv: new Uint8Array([2]),
  payloadAuthTag: new Uint8Array([3]),
  keyVersion: 'test-v1',
  availableAt: new Date('2026-07-29T23:59:48.000Z'),
  createdAt: new Date('2026-07-29T23:59:48.000Z'),
  expiresAt: new Date('2026-07-30T00:10:00.000Z'),
  attemptCount: 1,
} as const;

function createFixture(
  mailSendTimeoutMs = 20,
  mailDispatcherEnabled = false,
  backgroundJobMetrics?: {
    recordSucceeded: ReturnType<typeof vi.fn>;
    recordFailed: ReturnType<typeof vi.fn>;
  },
  mailDispatcherBatchSize = 20,
) {
  const prisma = {
    getDatabaseNow: vi.fn().mockResolvedValue(now),
    legalDocumentVersion: {
      findUnique: vi.fn().mockResolvedValue({ withdrawnAt: null }),
    },
    userAccount: {
      findFirst: vi.fn().mockResolvedValue({ id: 'user-1' }),
    },
  };
  const envelopeReader = {
    decrypt: vi.fn().mockReturnValue({
      schemaVersion: 1,
      mailKind: 'PASSWORD_RESET_VERIFICATION',
      email: 'student@kangwon.ac.kr',
      code: '123456',
      expiresInSeconds: 600,
    }),
  };
  const repository = {
    expirePayloads: vi.fn().mockResolvedValue(0),
    findOldestWaitingSince: vi.fn().mockResolvedValue(null),
    claimBatch: vi.fn().mockResolvedValue([event]),
    markAccepted: vi.fn().mockResolvedValue(true),
    markDeliveryFailure: vi.fn().mockResolvedValue(undefined),
    markSuperseded: vi.fn().mockResolvedValue(undefined),
  };
  const emailSender = {
    sendVerificationCode: vi.fn(),
    sendPasswordResetCode: vi.fn().mockResolvedValue({ providerMessageId: 'ses-1' }),
    sendPasswordChangeCode: vi.fn().mockResolvedValue({ providerMessageId: 'ses-1' }),
    sendPasswordChanged: vi.fn(),
    sendRecoveryEmailCode: vi.fn().mockResolvedValue({ providerMessageId: 'ses-1' }),
    sendFindEmailCode: vi.fn().mockResolvedValue({ providerMessageId: 'ses-1' }),
    sendLegalRevisionNotice: vi.fn().mockResolvedValue({ providerMessageId: 'ses-3' }),
  };
  const settings = {
    mailDispatcherEnabled,
    mailDispatcherIntervalMs: 1_000,
    mailDispatcherBatchSize,
    mailDispatcherClaimLeaseMs: 30_000,
    mailSendTimeoutMs,
  };
  const metrics = {
    recordDispatch: vi.fn(),
    recordOutboxLag: vi.fn(),
    recordSendDuration: vi.fn(),
  };
  const service = new AuthMailDispatcherService(
    prisma as never,
    envelopeReader as never,
    repository as never,
    emailSender,
    settings as never,
    { canStart: () => true, track: () => undefined, join: () => undefined } as never,
    metrics,
    backgroundJobMetrics as never,
  );
  return { service, prisma, repository, emailSender, metrics, envelopeReader };
}

type SendAnswer = { afterMs: number; error?: Error };

/**
 * A dispatcher on its timer (every second, 10 mails a batch, 5 seconds a send) over a queue in memory and a mail
 * server that answers each mail after a time of its own. Needs fake timers.
 */
function createQueueFixture(mailCount: number, answerOf: (index: number) => SendAnswer) {
  const fixture = createFixture(5_000, true, undefined, 10);
  const ids = Array.from({ length: mailCount }, (_value, index) => `mail-${index}`);
  const waiting = [...ids];
  const starts: { id: string; at: number }[] = [];
  let open = 0;
  let mostOpen = 0;
  fixture.repository.claimBatch.mockImplementation((_prisma: unknown, input: { limit: number }) =>
    Promise.resolve(waiting.splice(0, input.limit).map((id) => ({ ...event, id }))),
  );
  fixture.emailSender.sendPasswordResetCode.mockImplementation(
    async (input: { correlationId: string }) => {
      starts.push({ id: input.correlationId, at: performance.now() });
      open += 1;
      mostOpen = Math.max(mostOpen, open);
      const { afterMs, error } = answerOf(ids.indexOf(input.correlationId));
      // The dispatcher stops waiting at its own limit.
      await new Promise((resolve) => setTimeout(resolve, Math.min(afterMs, 5_000)));
      open -= 1;
      if (afterMs >= 5_000) return new Promise(() => undefined);
      if (error) throw error;
      return { providerMessageId: `ses-${input.correlationId}` };
    },
  );
  return { ...fixture, ids, starts, mostOpen: () => mostOpen };
}

/** Ends a dispatcher under fake timers, whatever it still has on its way. */
async function stop(service: AuthMailDispatcherService) {
  const closed = service.onModuleDestroy();
  await vi.advanceTimersByTimeAsync(SHUTDOWN_SEND_DRAIN_TIMEOUT_MS);
  await closed;
}

type AsyncMock = (...args: unknown[]) => Promise<unknown>;

const eventIdsOf = (mark: ReturnType<typeof vi.fn>, status?: string) =>
  mark.mock.calls
    .map(([, input]) => input as { eventId: string; status?: string })
    .filter((input) => status === undefined || input.status === status)
    .map((input) => input.eventId);

describe('AuthMailDispatcherService', () => {
  it.each([true, false])(
    'enabled=%s에 따라 timer를 등록하고 destroy 뒤에는 실행하지 않는다',
    async (enabled) => {
      vi.useFakeTimers();
      const { service, prisma, repository } = createFixture(1_000, enabled);
      repository.claimBatch.mockResolvedValue([]);
      try {
        service.onApplicationBootstrap();
        expect(vi.getTimerCount()).toBe(enabled ? 1 : 0);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(repository.claimBatch).toHaveBeenCalledTimes(enabled ? 1 : 0);
        await service.onModuleDestroy();
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(2_000);
        expect(prisma.getDatabaseNow).toHaveBeenCalledTimes(enabled ? 1 : 0);
      } finally {
        await stop(service);
        vi.clearAllTimers();
        vi.useRealTimers();
      }
    },
  );

  it.each(['clock', 'expire', 'claim'] as const)(
    '%s 초기 실패 뒤 다음 timer tick은 mail을 처리한다',
    async (failurePoint) => {
      vi.useFakeTimers();
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { service, prisma, repository, emailSender } = createFixture(1_000, true);
      const error = new Error(`${failurePoint} unavailable`);
      if (failurePoint === 'clock') prisma.getDatabaseNow.mockRejectedValueOnce(error);
      else if (failurePoint === 'expire') repository.expirePayloads.mockRejectedValueOnce(error);
      else repository.claimBatch.mockRejectedValueOnce(error);
      try {
        service.onApplicationBootstrap();
        await vi.advanceTimersByTimeAsync(1_000);
        expect(warn).toHaveBeenCalledOnce();
        expect(repository.claimBatch).toHaveBeenCalledTimes(failurePoint === 'claim' ? 1 : 0);
        expect(emailSender.sendPasswordResetCode).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1_000);
        expect(prisma.getDatabaseNow).toHaveBeenCalledTimes(2);
        expect(repository.claimBatch).toHaveBeenCalledTimes(failurePoint === 'claim' ? 2 : 1);
        expect(emailSender.sendPasswordResetCode).toHaveBeenCalledOnce();
        expect(repository.markAccepted).toHaveBeenCalledOnce();
        expect(repository.markDeliveryFailure).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledOnce();
      } finally {
        await stop(service);
        vi.clearAllTimers();
        vi.useRealTimers();
        warn.mockRestore();
      }
    },
  );

  it('provider acceptance receipt 뒤에만 candidate를 활성화한다', async () => {
    const { service, repository, emailSender, metrics } = createFixture(1_000);

    await expect(service.dispatchOnce(now)).resolves.toEqual({
      claimedCount: 1,
      acceptedCount: 1,
      failedCount: 0,
      unknownCount: 0,
      supersededCount: 0,
    });
    expect(emailSender.sendPasswordResetCode).toHaveBeenCalledWith(
      expect.objectContaining({ correlationId: 'mail-1' }),
    );
    expect(repository.markAccepted).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ providerMessageId: 'ses-1' }),
    );
    expect(metrics.recordOutboxLag).toHaveBeenCalledWith(12);
    expect(metrics.recordDispatch).toHaveBeenCalledWith('accepted');
  });

  it('비밀번호 변경 알림 envelope은 code 없이 변경 알림 발송으로 보낸다', async () => {
    const { service, repository, emailSender, envelopeReader } = createFixture(1_000);
    repository.claimBatch.mockResolvedValue([
      { ...event, mailKind: 'PASSWORD_CHANGED', verificationCodeId: null, purpose: null },
    ]);
    envelopeReader.decrypt.mockReturnValue({
      schemaVersion: 1,
      mailKind: 'PASSWORD_CHANGED',
      email: 'student@kangwon.ac.kr',
    });
    emailSender.sendPasswordChanged.mockResolvedValue({ providerMessageId: 'ses-2' });

    await expect(service.dispatchOnce(now)).resolves.toMatchObject({ acceptedCount: 1 });
    expect(emailSender.sendPasswordChanged).toHaveBeenCalledWith({
      email: 'student@kangwon.ac.kr',
      correlationId: 'mail-1',
    });
    expect(emailSender.sendVerificationCode).not.toHaveBeenCalled();
    expect(emailSender.sendPasswordResetCode).not.toHaveBeenCalled();
  });

  it('비밀번호 변경 인증 envelope은 변경 code 발송으로 보낸다', async () => {
    const { service, repository, emailSender, envelopeReader } = createFixture(1_000);
    repository.claimBatch.mockResolvedValue([
      { ...event, mailKind: 'PASSWORD_CHANGE_VERIFICATION', purpose: 'CHANGE_PASSWORD' },
    ]);
    envelopeReader.decrypt.mockReturnValue({
      schemaVersion: 1,
      mailKind: 'PASSWORD_CHANGE_VERIFICATION',
      email: 'student@kangwon.ac.kr',
      code: '123456',
      expiresInSeconds: 600,
    });

    await expect(service.dispatchOnce(now)).resolves.toMatchObject({ acceptedCount: 1 });
    expect(emailSender.sendPasswordChangeCode).toHaveBeenCalledWith({
      email: 'student@kangwon.ac.kr',
      code: '123456',
      expiresInSeconds: 600,
      correlationId: 'mail-1',
      abortSignal: expect.any(AbortSignal) as AbortSignal,
    });
    expect(emailSender.sendVerificationCode).not.toHaveBeenCalled();
    expect(emailSender.sendPasswordResetCode).not.toHaveBeenCalled();
  });

  it.each([
    ['RECOVERY_EMAIL_VERIFICATION', 'RECOVERY_EMAIL', 'sendRecoveryEmailCode'],
    ['FIND_EMAIL_VERIFICATION', 'FIND_EMAIL', 'sendFindEmailCode'],
  ] as const)('%s envelope은 그 code 발송으로 보낸다', async (mailKind, purpose, method) => {
    const { service, repository, emailSender, envelopeReader } = createFixture(1_000);
    repository.claimBatch.mockResolvedValue([{ ...event, mailKind, purpose }]);
    envelopeReader.decrypt.mockReturnValue({
      schemaVersion: 1,
      mailKind,
      email: 'backup@example.com',
      code: '123456',
      expiresInSeconds: 600,
    });

    await expect(service.dispatchOnce(now)).resolves.toMatchObject({ acceptedCount: 1 });
    expect(emailSender[method]).toHaveBeenCalledWith({
      email: 'backup@example.com',
      code: '123456',
      expiresInSeconds: 600,
      correlationId: 'mail-1',
      abortSignal: expect.any(AbortSignal) as AbortSignal,
    });
    expect(emailSender.sendVerificationCode).not.toHaveBeenCalled();
    expect(emailSender.sendPasswordResetCode).not.toHaveBeenCalled();
  });

  it('claimed batch에서 가장 오래된 mail의 lag을 owner-local gauge로 한 번 기록한다', async () => {
    const { service, repository, metrics } = createFixture(1_000);
    repository.claimBatch.mockResolvedValue([
      event,
      {
        ...event,
        id: 'mail-older',
        availableAt: new Date('2026-07-29T23:59:30.000Z'),
        createdAt: new Date('2026-07-29T23:59:30.000Z'),
      },
    ]);

    await service.dispatchOnce(now);

    expect(metrics.recordOutboxLag).toHaveBeenCalledOnce();
    expect(metrics.recordOutboxLag).toHaveBeenCalledWith(30);
  });

  it('lag은 만든 시각이 아니라 보낼 수 있게 된 시각(availableAt)부터 센다', async () => {
    const { service, repository, metrics } = createFixture(1_000);
    // A revision notice mail queued ten minutes ago that became available five seconds ago.
    repository.claimBatch.mockResolvedValue([
      {
        ...event,
        availableAt: new Date('2026-07-29T23:59:55.000Z'),
        createdAt: new Date('2026-07-29T23:50:00.000Z'),
      },
    ]);

    await service.dispatchOnce(now);

    expect(metrics.recordOutboxLag).toHaveBeenCalledWith(5);
  });

  it('집지 못하고 뒤에 남은 mail이 더 오래됐으면 그 mail의 lag을 기록한다', async () => {
    const { service, repository, metrics } = createFixture(1_000);
    // Code mails fill the batch while a revision notice has waited for two minutes.
    repository.findOldestWaitingSince.mockResolvedValue(new Date('2026-07-29T23:58:00.000Z'));

    await service.dispatchOnce(now);

    expect(repository.findOldestWaitingSince).toHaveBeenCalledWith(expect.anything(), now);
    expect(metrics.recordOutboxLag).toHaveBeenCalledOnce();
    expect(metrics.recordOutboxLag).toHaveBeenCalledWith(120);
  });

  describe('개정 안내 메일', () => {
    const noticeEvent = {
      ...event,
      mailKind: 'LEGAL_REVISION_NOTICE',
      verificationCodeId: null,
      purpose: null,
      expiresAt: new Date('2026-08-31T15:00:00.000Z'),
    } as const;
    const noticeEnvelope = {
      schemaVersion: 1,
      mailKind: 'LEGAL_REVISION_NOTICE',
      email: 'student@kangwon.ac.kr',
      legalVersionId: 'version-1',
      documentKind: 'PRIVACY_POLICY',
      appliesFrom: '2026-09-01',
      changeSummary: '주요 변경: 위탁을 더했다.',
    } as const;

    it('철회되지 않은 판이면 개정 안내 발송으로 보내고 인증 메일 경로와 같은 결과·지표를 남긴다', async () => {
      const { service, prisma, repository, emailSender, envelopeReader, metrics } =
        createFixture(1_000);
      repository.claimBatch.mockResolvedValue([noticeEvent]);
      envelopeReader.decrypt.mockReturnValue(noticeEnvelope);

      await expect(service.dispatchOnce(now)).resolves.toMatchObject({
        claimedCount: 1,
        acceptedCount: 1,
      });
      expect(prisma.legalDocumentVersion.findUnique).toHaveBeenCalledWith({
        where: { id: 'version-1' },
        select: { withdrawnAt: true },
      });
      expect(prisma.userAccount.findFirst).toHaveBeenCalledWith({
        where: { id: 'user-1', deletedAt: null, kind: 'MEMBER' },
        select: { id: true },
      });
      expect(emailSender.sendLegalRevisionNotice).toHaveBeenCalledWith({
        email: 'student@kangwon.ac.kr',
        documentKind: 'PRIVACY_POLICY',
        appliesFrom: '2026-09-01',
        changeSummary: '주요 변경: 위탁을 더했다.',
        correlationId: 'mail-1',
      });
      expect(repository.markAccepted).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ eventId: 'mail-1', providerMessageId: 'ses-3' }),
      );
      expect(metrics.recordDispatch).toHaveBeenCalledWith('accepted');
    });

    it.each([
      ['철회된 판', { withdrawnAt: new Date('2026-07-29T00:00:00.000Z') }],
      ['없는 판', null],
    ])('%s의 안내는 보내지 않고 SUPERSEDED로 끝낸다', async (_label, version) => {
      const { service, prisma, repository, emailSender, envelopeReader, metrics } =
        createFixture(1_000);
      repository.claimBatch.mockResolvedValue([noticeEvent]);
      envelopeReader.decrypt.mockReturnValue(noticeEnvelope);
      prisma.legalDocumentVersion.findUnique.mockResolvedValue(version);

      await expect(service.dispatchOnce(now)).resolves.toMatchObject({
        acceptedCount: 0,
        supersededCount: 1,
      });
      expect(emailSender.sendLegalRevisionNotice).not.toHaveBeenCalled();
      expect(repository.markSuperseded).toHaveBeenCalledWith(prisma, { eventId: 'mail-1', now });
      expect(metrics.recordDispatch).toHaveBeenCalledWith('superseded');
    });

    it.each([
      ['발송 차례 전에 탈퇴한 회원', { ...noticeEvent }, null],
      ['대상 회원이 없는 행', { ...noticeEvent, targetUserId: null }, { id: 'user-1' }],
    ])('%s에게는 보내지 않고 SUPERSEDED로 끝낸다', async (_label, claimed, member) => {
      const { service, prisma, repository, emailSender, envelopeReader, metrics } =
        createFixture(1_000);
      repository.claimBatch.mockResolvedValue([claimed]);
      envelopeReader.decrypt.mockReturnValue(noticeEnvelope);
      prisma.userAccount.findFirst.mockResolvedValue(member);

      await expect(service.dispatchOnce(now)).resolves.toMatchObject({
        acceptedCount: 0,
        supersededCount: 1,
      });
      expect(emailSender.sendLegalRevisionNotice).not.toHaveBeenCalled();
      expect(repository.markSuperseded).toHaveBeenCalledWith(prisma, { eventId: 'mail-1', now });
      expect(metrics.recordDispatch).toHaveBeenCalledWith('superseded');
    });

    it('provider 실패는 인증 메일과 같은 실패 결과·지표로 끝낸다', async () => {
      const { service, repository, emailSender, envelopeReader, metrics } = createFixture(1_000);
      repository.claimBatch.mockResolvedValue([noticeEvent]);
      envelopeReader.decrypt.mockReturnValue(noticeEnvelope);
      emailSender.sendLegalRevisionNotice.mockRejectedValue(
        new SesEmailSenderError('MESSAGE_REJECTED', 'SES email send failed: MESSAGE_REJECTED'),
      );
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      try {
        await expect(service.dispatchOnce(now)).resolves.toMatchObject({ failedCount: 1 });
      } finally {
        warn.mockRestore();
      }
      expect(repository.markDeliveryFailure).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          eventId: 'mail-1',
          status: 'FAILED',
          providerErrorCategory: 'MESSAGE_REJECTED',
        }),
      );
      expect(metrics.recordDispatch).toHaveBeenCalledWith('failed');
    });
  });

  it('provider timeout은 UNKNOWN으로 종료하고 동일 payload를 재시도 상태로 돌리지 않는다', async () => {
    const { service, repository, emailSender } = createFixture();
    emailSender.sendPasswordResetCode.mockReturnValue(new Promise(() => undefined));

    const result = await service.dispatchOnce(now);

    expect(result.unknownCount).toBe(1);
    expect(repository.markDeliveryFailure).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'UNKNOWN', providerErrorCategory: 'TIMEOUT' }),
    );
  });

  it('설정한 시간까지 기다리고, 그 시간이 지나면 UNKNOWN으로 끝낸다', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service, repository, emailSender } = createFixture(5_000);
    emailSender.sendPasswordResetCode.mockReturnValue(new Promise(() => undefined));
    try {
      const dispatched = service.dispatchOnce(now);
      await vi.advanceTimersByTimeAsync(4_999);
      expect(emailSender.sendPasswordResetCode).toHaveBeenCalledOnce();
      expect(repository.markDeliveryFailure).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      await expect(dispatched).resolves.toMatchObject({ unknownCount: 1, failedCount: 0 });
      expect(repository.markDeliveryFailure).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        expect.objectContaining({ status: 'UNKNOWN', providerErrorCategory: 'TIMEOUT' }),
      );
      expect(emailSender.sendPasswordResetCode).toHaveBeenCalledOnce();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
      warn.mockRestore();
    }
  });

  it.each([
    ['SIGNUP_VERIFICATION', 'sendVerificationCode'],
    ['PASSWORD_RESET_VERIFICATION', 'sendPasswordResetCode'],
    ['PASSWORD_CHANGE_VERIFICATION', 'sendPasswordChangeCode'],
    ['RECOVERY_EMAIL_VERIFICATION', 'sendRecoveryEmailCode'],
    ['FIND_EMAIL_VERIFICATION', 'sendFindEmailCode'],
  ] as const)(
    '%s 메일은 시간이 지나면 발송을 끊고, 끊긴 오류가 아니라 TIMEOUT으로 한 번만 끝낸다',
    async (mailKind, method) => {
      const { service, repository, emailSender, envelopeReader } = createFixture();
      repository.claimBatch.mockResolvedValue([{ ...event, mailKind }]);
      envelopeReader.decrypt.mockReturnValue({
        schemaVersion: 1,
        mailKind,
        email: 'student@kangwon.ac.kr',
        code: '123456',
        expiresInSeconds: 600,
      });
      const cut = vi.fn();
      emailSender[method].mockImplementation(
        ({ abortSignal }: { abortSignal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            abortSignal.addEventListener('abort', () => {
              cut();
              reject(new SesEmailSenderError('TRANSIENT'));
            });
          }),
      );

      await expect(service.dispatchOnce(now)).resolves.toMatchObject({ unknownCount: 1 });

      expect(cut).toHaveBeenCalledOnce();
      expect(emailSender[method]).toHaveBeenCalledOnce();
      expect(repository.markAccepted).not.toHaveBeenCalled();
      expect(repository.markDeliveryFailure).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        expect.objectContaining({ status: 'UNKNOWN', providerErrorCategory: 'TIMEOUT' }),
      );
    },
  );

  it.each([
    ['PASSWORD_CHANGED', 'sendPasswordChanged', {}],
    [
      'LEGAL_REVISION_NOTICE',
      'sendLegalRevisionNotice',
      {
        legalVersionId: 'version-1',
        documentKind: 'PRIVACY_POLICY',
        appliesFrom: '2026-09-01',
        changeSummary: '주요 변경',
      },
    ],
  ] as const)(
    '다시 보낼 길이 없는 %s 메일은 끊는 신호 없이 보내고, 기다림만 UNKNOWN으로 끝낸다',
    async (mailKind, method, fields) => {
      const { service, repository, emailSender, envelopeReader } = createFixture();
      repository.claimBatch.mockResolvedValue([{ ...event, mailKind, verificationCodeId: null }]);
      envelopeReader.decrypt.mockReturnValue({
        schemaVersion: 1,
        mailKind,
        email: 'student@kangwon.ac.kr',
        ...fields,
      });
      emailSender[method].mockReturnValue(new Promise(() => undefined));

      await expect(service.dispatchOnce(now)).resolves.toMatchObject({ unknownCount: 1 });

      expect(emailSender[method]).toHaveBeenCalledOnce();
      expect(emailSender[method].mock.calls[0]![0]).not.toHaveProperty('abortSignal');
      expect(repository.markDeliveryFailure).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        expect.objectContaining({ status: 'UNKNOWN', providerErrorCategory: 'TIMEOUT' }),
      );
    },
  );

  it('provider의 definitive rejection은 FAILED로 종료한다', async () => {
    const { service, repository, emailSender } = createFixture();
    emailSender.sendPasswordResetCode.mockRejectedValue(
      new SesEmailSenderError('MESSAGE_REJECTED'),
    );

    const result = await service.dispatchOnce(now);

    expect(result.failedCount).toBe(1);
    expect(repository.markDeliveryFailure).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'FAILED' }),
    );
  });

  it('provider 실패 log에 SES 오류 이름·HTTP status·고정 hint를 남기고 provider 원문·주소·식별자는 남기지 않는다', async () => {
    const { service, emailSender } = createFixture();
    emailSender.sendPasswordResetCode.mockRejectedValue(
      toSesEmailSenderError(
        Object.assign(
          new Error(
            'Configuration set <dormduri-production> does not exist for student@kangwon.ac.kr in 123456789012.',
          ),
          { name: 'NotFoundException', $metadata: { httpStatusCode: 404 } },
        ),
      ),
    );
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      await service.dispatchOnce(now);
      expect(warn).toHaveBeenCalledOnce();
      const line = String(warn.mock.calls[0]?.[0]);
      expect(line).toContain('outcome=FAILED');
      expect(line).toContain('category=CONFIG_INVALID');
      expect(line).toContain('providerError=NotFoundException');
      expect(line).toContain('httpStatus=404');
      expect(line).toContain('hint=configuration-set-missing');
      expect(line).not.toMatch(/kangwon|123456789012|dormduri-production|does not exist/u);
    } finally {
      warn.mockRestore();
    }
  });

  it('집는 단계가 겹치면 두 번째는 집지 않고, 보내는 중에는 남은 자리만큼 더 집는다', async () => {
    vi.useFakeTimers();
    const { service, repository, emailSender } = createFixture(1_000, false, undefined, 1);
    let claimed!: (events: unknown[]) => void;
    repository.claimBatch.mockReturnValueOnce(new Promise((resolve) => (claimed = resolve)));
    emailSender.sendPasswordResetCode.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ providerMessageId: 'ses' }), 900)),
    );
    const nothing = {
      claimedCount: 0,
      acceptedCount: 0,
      failedCount: 0,
      unknownCount: 0,
      supersededCount: 0,
    };
    try {
      const first = service.dispatchOnce(now);
      await vi.advanceTimersByTimeAsync(0);
      await expect(service.dispatchOnce(now)).resolves.toEqual(nothing);
      expect(repository.claimBatch).toHaveBeenCalledOnce();

      claimed([event]);
      await vi.advanceTimersByTimeAsync(0);
      expect(emailSender.sendPasswordResetCode).toHaveBeenCalledOnce();
      repository.claimBatch.mockResolvedValueOnce([{ ...event, id: 'mail-2' }]);
      const second = service.dispatchOnce(now);
      await vi.advanceTimersByTimeAsync(0);
      expect(repository.claimBatch).toHaveBeenCalledTimes(2);

      // Two batches are on their way now.
      await expect(service.dispatchOnce(now)).resolves.toEqual(nothing);
      expect(repository.claimBatch).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(3_000);
      await expect(first).resolves.toMatchObject({ acceptedCount: 1 });
      await expect(second).resolves.toMatchObject({ acceptedCount: 1 });
    } finally {
      await service.onModuleDestroy();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  describe('느린 메일 서버', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it.each([200, 500])(
      '답이 %dms 걸려도 1분에 요청될 237통을 30초 안에 보낸다',
      async (afterMs) => {
        const { service, repository, ids } = createQueueFixture(237, () => ({ afterMs }));
        service.onApplicationBootstrap();

        await vi.advanceTimersByTimeAsync(30_000);

        expect(eventIdsOf(repository.markAccepted).sort()).toEqual([...ids].sort());
        await stop(service);
      },
    );

    it('모든 답이 발송 제한까지 걸려도 초당 4통을 보내고, 동시에 두 묶음을 넘기지 않는다', async () => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { service, repository, starts, mostOpen } = createQueueFixture(400, () => ({
        afterMs: 5_000,
      }));
      service.onApplicationBootstrap();

      await vi.advanceTimersByTimeAsync(60_000);

      expect(starts.length).toBeGreaterThanOrEqual(200);
      expect(mostOpen()).toBe(20);
      const limits = repository.claimBatch.mock.calls.map(
        ([, input]) => (input as { limit: number }).limit,
      );
      expect(Math.max(...limits)).toBe(10);
      await stop(service);
    });

    it('집는 데 걸린 시간이 들쭉날쭉해도 어느 1초에도 한 묶음보다 많이 시작하지 않는다', async () => {
      const { service, repository, starts } = createQueueFixture(100, () => ({ afterMs: 50 }));
      const claimNow = repository.claimBatch.getMockImplementation() as AsyncMock;
      const claimDelays = [900, 0, 700, 0, 300];
      repository.claimBatch.mockImplementation(async (...args: unknown[]) => {
        await new Promise((resolve) => setTimeout(resolve, claimDelays.shift() ?? 0));
        return claimNow(...args);
      });
      service.onApplicationBootstrap();

      await vi.advanceTimersByTimeAsync(30_000);

      expect(starts).toHaveLength(100);
      const gaps = starts.slice(10).map((start, index) => start.at - starts[index]!.at);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1_000);
      await stop(service);
    });

    it('거절과 시간 초과가 섞여도 한 통은 한 번만 보내고 결과도 하나다', async () => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { service, repository, ids, starts } = createQueueFixture(60, (index) => {
        if (index % 3 === 1) return { afterMs: 5_000 };
        if (index % 3 === 2) {
          return { afterMs: 300, error: new SesEmailSenderError('MESSAGE_REJECTED') };
        }
        return { afterMs: 200 };
      });
      service.onApplicationBootstrap();

      await vi.advanceTimersByTimeAsync(60_000);

      const third = (rest: number) => ids.filter((_id, index) => index % 3 === rest);
      expect(starts.map((start) => start.id).sort()).toEqual([...ids].sort());
      expect(eventIdsOf(repository.markAccepted).sort()).toEqual(third(0).sort());
      expect(eventIdsOf(repository.markDeliveryFailure, 'UNKNOWN').sort()).toEqual(third(1).sort());
      expect(eventIdsOf(repository.markDeliveryFailure, 'FAILED').sort()).toEqual(third(2).sort());
      await stop(service);
    });

    it('보내는 중인 메일이 다시 집혀도 두 번 보내지 않는다', async () => {
      const { service, repository, emailSender } = createFixture(5_000, true, undefined, 10);
      emailSender.sendPasswordResetCode.mockImplementation(
        () =>
          new Promise((resolve) => setTimeout(() => resolve({ providerMessageId: 's' }), 3_500)),
      );
      repository.claimBatch.mockResolvedValue([]).mockResolvedValueOnce([event]);
      repository.claimBatch.mockResolvedValueOnce([event]);
      service.onApplicationBootstrap();

      await vi.advanceTimersByTimeAsync(10_000);

      expect(repository.claimBatch.mock.calls.length).toBeGreaterThan(2);
      expect(emailSender.sendPasswordResetCode).toHaveBeenCalledOnce();
      expect(eventIdsOf(repository.markAccepted)).toEqual(['mail-1']);
      await stop(service);
    });

    it('한 통의 결과를 쓰지 못해도 나머지는 끝내고 그 tick은 실패로 남긴다', async () => {
      const { service, repository } = createQueueFixture(10, () => ({ afterMs: 100 }));
      const unavailable = new Error('database unavailable');
      const failFor = (id: string) => (_prisma: unknown, input: { eventId: string }) =>
        input.eventId === id ? Promise.reject(unavailable) : Promise.resolve(true);
      repository.markAccepted.mockImplementation(failFor('mail-3'));
      repository.markDeliveryFailure.mockImplementation(failFor('mail-3'));

      const run = expect(service.dispatchOnce(now)).rejects.toBe(unavailable);
      await vi.advanceTimersByTimeAsync(1_000);
      await run;

      expect(new Set(eventIdsOf(repository.markAccepted)).size).toBe(10);
    });

    it('집기와 결과 쓰기는 한 번에 하나씩 한다', async () => {
      const { service, repository } = createQueueFixture(40, () => ({ afterMs: 200 }));
      let open = 0;
      let mostOpen = 0;
      for (const work of [repository.claimBatch, repository.markAccepted]) {
        const answer = (work.getMockImplementation() ?? (() => Promise.resolve(true))) as AsyncMock;
        work.mockImplementation(async (...args: unknown[]) => {
          open += 1;
          mostOpen = Math.max(mostOpen, open);
          await new Promise((resolve) => setTimeout(resolve, 20));
          open -= 1;
          return answer(...args);
        });
      }
      service.onApplicationBootstrap();

      await vi.advanceTimersByTimeAsync(10_000);

      expect(repository.markAccepted).toHaveBeenCalledTimes(40);
      expect(mostOpen).toBe(1);
      await stop(service);
    });

    it('꺼질 때 보내던 메일의 결과를 쓴 뒤에 끝난다', async () => {
      const { service, repository } = createQueueFixture(5, () => ({ afterMs: 2_000 }));
      service.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(1_500);
      expect(repository.markAccepted).not.toHaveBeenCalled();

      const closed = service.onModuleDestroy();
      await vi.advanceTimersByTimeAsync(2_000);
      await closed;

      expect(repository.markAccepted).toHaveBeenCalledTimes(5);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('결과를 쓰지 못한 채 상한이 지나면 남은 수만 남기고 끝난다', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { service, repository } = createQueueFixture(2, () => ({ afterMs: 100 }));
      repository.markAccepted.mockReturnValue(new Promise(() => undefined));
      service.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(1_500);

      let ended = false;
      const closed = Promise.resolve(service.onModuleDestroy()).then(() => (ended = true));
      await vi.advanceTimersByTimeAsync(SHUTDOWN_SEND_DRAIN_TIMEOUT_MS - 1);
      expect(ended).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await closed;

      expect(warn).toHaveBeenCalledExactlyOnceWith(
        '[AuthMailDispatcher] mails still on their way after 6000ms shutdown wait count=2',
      );
    });
  });

  it.each([
    ['성공', () => Promise.resolve({ providerMessageId: 'ses-1' }), 'accepted'],
    ['거절', () => Promise.reject(new SesEmailSenderError('MESSAGE_REJECTED')), 'failed'],
    ['시간 초과', () => new Promise(() => undefined), 'unknown'],
  ] as const)(
    '메일 서버 응답 시간을 결과 종류와 함께 남긴다: %s',
    async (_label, answer, outcome) => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { service, emailSender, metrics } = createFixture();
      emailSender.sendPasswordResetCode.mockImplementation(answer);
      try {
        await service.dispatchOnce(now);
      } finally {
        warn.mockRestore();
      }

      expect(metrics.recordSendDuration).toHaveBeenCalledExactlyOnceWith(
        outcome,
        expect.any(Number),
      );
    },
  );

  it.each([
    ['성공', false, 'recordSucceeded'],
    ['실패', true, 'recordFailed'],
  ] as const)(
    '예약 tick %s는 공통 작업 metric(auth_mail_dispatcher)에 기록한다',
    async (_label, claimRejects, expected) => {
      vi.useFakeTimers({ now });
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const backgroundJobMetrics = { recordSucceeded: vi.fn(), recordFailed: vi.fn() };
      const { service, repository } = createFixture(20, true, backgroundJobMetrics);
      if (claimRejects) repository.claimBatch.mockRejectedValueOnce(new Error('claim unavailable'));
      try {
        service.onApplicationBootstrap();
        await vi.advanceTimersByTimeAsync(1_000);

        expect(backgroundJobMetrics[expected]).toHaveBeenCalledExactlyOnceWith(
          'auth_mail_dispatcher',
        );
        const other = expected === 'recordFailed' ? 'recordSucceeded' : 'recordFailed';
        expect(backgroundJobMetrics[other]).not.toHaveBeenCalled();
      } finally {
        await stop(service);
        vi.clearAllTimers();
        vi.useRealTimers();
        warn.mockRestore();
      }
    },
  );
});
