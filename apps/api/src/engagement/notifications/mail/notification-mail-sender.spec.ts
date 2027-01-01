import { Logger } from '@nestjs/common';
import type { SendEmailCommand } from '@aws-sdk/client-sesv2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type emailConfig from '#platform/mail/email.config.js';
import type { ConfigType } from '@nestjs/config';
import {
  SesNotificationMailSender,
  StubNotificationMailSender,
  type NotificationMailMessage,
} from './notification-mail-sender.js';

const message: NotificationMailMessage = {
  toEmail: 'member@example.com',
  kind: 'SUPPORT_APPEAL_RESOLVED',
  mail: { subject: '제목', html: '<p>본문</p>', text: '본문' },
  correlationId: 'mail-event-1',
};

describe('알림 메일 발송', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('SES로 보내고 tag에는 메일 종류와 대기열 행 id만 붙인다', async () => {
    const send = vi.fn((_command: SendEmailCommand) =>
      Promise.resolve({ MessageId: 'provider-1', $metadata: {} }),
    );
    const settings = {
      provider: 'ses',
      ses: { region: 'ap-northeast-2', fromEmail: 'no-reply@example.com' },
    } as unknown as ConfigType<typeof emailConfig>;

    await expect(new SesNotificationMailSender(settings, { send }).send(message)).resolves.toEqual({
      providerMessageId: 'provider-1',
    });

    const input = send.mock.calls[0]![0].input;
    expect(input.Destination).toEqual({ ToAddresses: ['member@example.com'] });
    expect(input.EmailTags).toEqual([
      { Name: 'notification-mail-kind', Value: 'SUPPORT_APPEAL_RESOLVED' },
      { Name: 'notification-outbox-id', Value: 'mail-event-1' },
    ]);
  });

  it('끊는 신호를 SES client까지 넘긴다', async () => {
    const send = vi.fn((_command: SendEmailCommand, _options?: { abortSignal: AbortSignal }) =>
      Promise.resolve({ MessageId: 'provider-1', $metadata: {} }),
    );
    const settings = {
      provider: 'ses',
      ses: { region: 'ap-northeast-2', fromEmail: 'no-reply@example.com' },
    } as unknown as ConfigType<typeof emailConfig>;
    const abortSignal = new AbortController().signal;

    await new SesNotificationMailSender(settings, { send }).send({ ...message, abortSignal });

    expect(send.mock.calls[0]![1]?.abortSignal).toBe(abortSignal);
  });

  it('stub은 주소를 log에 남기지 않는다', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    await new StubNotificationMailSender().send(message);

    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain('member@example.com');
  });
});
