import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MonitoredEmailSenderService } from './monitored-email-sender.service.js';
import { SesEmailSenderError } from '../../../platform/mail/ses-email-error.js';
import type { AuthSecurityEventService } from '../../security-events/auth-security-event.service.js';
import type { AuthSecurityEventInput } from '../../security-events/auth-security-event.types.js';

describe('MonitoredEmailSenderService', () => {
  const delegate = {
    sendVerificationCode: vi.fn(),
    sendPasswordResetCode: vi.fn(),
    sendPasswordChangeCode: vi.fn(),
    sendPasswordChanged: vi.fn(),
    sendRecoveryEmailCode: vi.fn(),
    sendFindEmailCode: vi.fn(),
    sendLegalRevisionNotice: vi.fn(),
  };
  const securityEvents = {
    record: vi.fn<(arg0: AuthSecurityEventInput) => Promise<void>>().mockResolvedValue(undefined),
  };
  const service = new MonitoredEmailSenderService(
    delegate,
    securityEvents as unknown as AuthSecurityEventService,
  );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('signup mail success를 code 없이 security event/metric으로 남긴다', async () => {
    delegate.sendVerificationCode.mockResolvedValue({ providerMessageId: 'message-1' });

    await service.sendVerificationCode({
      email: 'student@kangwon.ac.kr',
      code: '123456',
      expiresInSeconds: 600,
    });

    expect(securityEvents.record).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'MAIL_SEND_SUCCESS',
        severity: 'INFO',
        emailNormalized: 'student@kangwon.ac.kr',
        metadata: {
          purpose: 'SIGNUP',
          metricName: 'auth.mail.send.success',
          ttlSeconds: 600,
        },
      }),
    );
    expect(JSON.stringify(securityEvents.record.mock.calls)).not.toContain('123456');
  });

  it('개정 안내 발송도 같은 security event/metric에 별도 purpose로 남긴다', async () => {
    delegate.sendLegalRevisionNotice.mockResolvedValue({ providerMessageId: 'message-3' });

    await service.sendLegalRevisionNotice({
      email: 'student@kangwon.ac.kr',
      documentKind: 'PRIVACY_POLICY',
      appliesFrom: '2026-09-01',
      changeSummary: '주요 변경: 위탁을 더했다.',
    });

    expect(securityEvents.record).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'MAIL_SEND_SUCCESS',
        severity: 'INFO',
        emailNormalized: 'student@kangwon.ac.kr',
        metadata: {
          purpose: 'LEGAL_REVISION_NOTICE',
          metricName: 'auth.mail.send.success',
        },
      }),
    );
  });

  it('reset mail failure를 provider category와 함께 기록하고 원래 error는 유지한다', async () => {
    delegate.sendPasswordResetCode.mockRejectedValue(new Error('SES throttled: raw provider text'));

    await expect(
      service.sendPasswordResetCode({
        email: 'student@kangwon.ac.kr',
        code: '654321',
        expiresInSeconds: 900,
      }),
    ).rejects.toThrow('SES throttled');

    expect(securityEvents.record).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'MAIL_SEND_FAILURE',
        severity: 'WARNING',
        emailNormalized: 'student@kangwon.ac.kr',
        metadata: {
          purpose: 'RESET_PASSWORD',
          metricName: 'auth.mail.send.failure',
          providerErrorCategory: 'Error',
          ttlSeconds: 900,
        },
      }),
    );
    expect(JSON.stringify(securityEvents.record.mock.calls)).not.toContain('654321');
  });

  it('change mail success를 변경 목적으로 기록하고 code는 남기지 않는다', async () => {
    delegate.sendPasswordChangeCode.mockResolvedValue({ providerMessageId: 'ses-3' });

    await expect(
      service.sendPasswordChangeCode({
        email: 'student@kangwon.ac.kr',
        code: '246810',
        expiresInSeconds: 600,
      }),
    ).resolves.toEqual({ providerMessageId: 'ses-3' });

    expect(securityEvents.record).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'MAIL_SEND_SUCCESS',
        emailNormalized: 'student@kangwon.ac.kr',
        metadata: expect.objectContaining({ purpose: 'CHANGE_PASSWORD' }) as unknown,
      }),
    );
    expect(JSON.stringify(securityEvents.record.mock.calls)).not.toContain('246810');
  });

  it.each([
    ['sendRecoveryEmailCode', 'RECOVERY_EMAIL'],
    ['sendFindEmailCode', 'FIND_EMAIL'],
  ] as const)('%s success를 %s 목적으로 기록하고 code는 남기지 않는다', async (method, purpose) => {
    delegate[method].mockResolvedValue({ providerMessageId: 'ses-4' });

    await expect(
      service[method]({ email: 'backup@example.com', code: '135790', expiresInSeconds: 600 }),
    ).resolves.toEqual({ providerMessageId: 'ses-4' });

    expect(securityEvents.record).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'MAIL_SEND_SUCCESS',
        emailNormalized: 'backup@example.com',
        metadata: expect.objectContaining({ purpose }) as unknown,
      }),
    );
    expect(JSON.stringify(securityEvents.record.mock.calls)).not.toContain('135790');
  });

  it('SES bounded provider category를 raw provider message 없이 기록한다', async () => {
    delegate.sendVerificationCode.mockRejectedValue(
      new SesEmailSenderError('THROTTLED', 'SES email send failed: THROTTLED'),
    );

    await expect(
      service.sendVerificationCode({
        email: 'student@kangwon.ac.kr',
        code: '123456',
        expiresInSeconds: 600,
      }),
    ).rejects.toMatchObject({ providerErrorCategory: 'THROTTLED' });

    const [event] = securityEvents.record.mock.calls.at(-1) ?? [];
    expect(event).toMatchObject({
      type: 'MAIL_SEND_FAILURE',
      metadata: {
        purpose: 'SIGNUP',
        metricName: 'auth.mail.send.failure',
        providerErrorCategory: 'THROTTLED',
        ttlSeconds: 600,
      },
    });
    expect(JSON.stringify(securityEvents.record.mock.calls)).not.toContain('123456');
    expect(JSON.stringify(securityEvents.record.mock.calls)).not.toContain('SES email send failed');
  });
});
