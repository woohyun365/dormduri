import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import emailConfig from '#platform/mail/email.config.js';
import {
  buildSesMailInput,
  resolveSesEmailConfig,
  SES_EMAIL_CLIENT,
  SesMailTransport,
  type MailSendReceipt,
  type RenderedMail,
  type SesEmailClient,
} from '#platform/mail/ses-mail-transport.js';
import type { NotificationMailKind } from './notification-mail-content.js';

export const NOTIFICATION_MAIL_SENDER = Symbol('NOTIFICATION_MAIL_SENDER');

export type NotificationMailMessage = {
  toEmail: string;
  kind: NotificationMailKind;
  mail: RenderedMail;
  /** The outbox row the mail came from. */
  correlationId: string;
  /** Cuts the send off when the wait for it ends. */
  abortSignal?: AbortSignal;
};

export type NotificationMailSender = {
  send(message: NotificationMailMessage): Promise<MailSendReceipt>;
};

/** Development and test: one log line without the address. selectMailProvider refuses it in production. */
@Injectable()
export class StubNotificationMailSender implements NotificationMailSender {
  private readonly logger = new Logger(StubNotificationMailSender.name);

  send(message: NotificationMailMessage): Promise<MailSendReceipt> {
    this.logger.log(
      `[stub] notification mail kind=${message.kind} eventId=${message.correlationId}`,
    );
    return Promise.resolve({ providerMessageId: null });
  }
}

@Injectable()
export class SesNotificationMailSender implements NotificationMailSender {
  private readonly transport: SesMailTransport;

  constructor(
    @Inject(emailConfig.KEY)
    private readonly settings: ConfigType<typeof emailConfig>,
    @Optional()
    @Inject(SES_EMAIL_CLIENT)
    clientOverride?: SesEmailClient,
  ) {
    this.transport = new SesMailTransport(settings, clientOverride);
  }

  async send(message: NotificationMailMessage): Promise<MailSendReceipt> {
    return this.transport.send(
      buildSesMailInput({
        toEmail: message.toEmail,
        mail: message.mail,
        config: resolveSesEmailConfig(this.settings),
        tags: [
          { name: 'notification-mail-kind', value: message.kind },
          { name: 'notification-outbox-id', value: message.correlationId },
        ],
      }),
      message.abortSignal,
    );
  }
}
