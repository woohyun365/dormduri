import { describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { SesEmailSenderError, toSesEmailSenderError } from '../../platform/mail/ses-email-error.js';
import { AuthMailDispatcherService } from './auth-mail-dispatcher.service.js';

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
    mailDispatcherBatchSize: 20,
    mailDispatcherClaimLeaseMs: 30_000,
    mailSendTimeoutMs,
  };
  const metrics = {
    recordDispatch: vi.fn(),
    recordOutboxLag: vi.fn(),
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
        service.onModuleDestroy();
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(2_000);
        expect(prisma.getDatabaseNow).toHaveBeenCalledTimes(enabled ? 1 : 0);
      } finally {
        service.onModuleDestroy();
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
        service.onModuleDestroy();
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

  it('동일 process의 overlapping tick은 두 번째 claim을 시작하지 않는다', async () => {
    vi.useFakeTimers();
    const { service, repository, emailSender } = createFixture(1_000);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    emailSender.sendPasswordResetCode.mockImplementationOnce(async () => {
      await pending;
      return { providerMessageId: 'ses-1' };
    });

    const first = service.dispatchOnce(now);
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(emailSender.sendPasswordResetCode).toHaveBeenCalledOnce();
      await expect(service.dispatchOnce(now)).resolves.toEqual({
        claimedCount: 0,
        acceptedCount: 0,
        failedCount: 0,
        unknownCount: 0,
        supersededCount: 0,
      });
      expect(repository.claimBatch).toHaveBeenCalledOnce();
      release();
      await expect(first).resolves.toMatchObject({ acceptedCount: 1 });
      await expect(service.dispatchOnce(now)).resolves.toMatchObject({ acceptedCount: 1 });
      expect(repository.claimBatch).toHaveBeenCalledTimes(2);
    } finally {
      release();
      await Promise.allSettled([first]);
      service.onModuleDestroy();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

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
        service.onModuleDestroy();
        vi.clearAllTimers();
        vi.useRealTimers();
        warn.mockRestore();
      }
    },
  );
});
