import type { SendEmailCommandInput } from '@aws-sdk/client-sesv2';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import emailConfig from '#platform/mail/email.config.js';
import {
  buildSesMailInput,
  resolveSesEmailConfig,
  SES_EMAIL_CLIENT,
  SesMailTransport,
  type RenderedMail,
  type ResolvedSesEmailConfig,
  type SesEmailClient,
} from '#platform/mail/ses-mail-transport.js';
import { legalRevisionNoticeMailInput } from '../../mail/auth-mail-legal-notice.js';
import { renderAuthMail } from '../../mail/auth-mail-render.js';
import type {
  EmailSendReceipt,
  EmailSender,
  FindEmailCodeMailInput,
  LegalRevisionNoticeMailInput,
  PasswordChangedMailInput,
  PasswordChangeCodeMailInput,
  PasswordResetMailInput,
  RecoveryEmailCodeMailInput,
  VerificationCodeMailInput,
} from './email-sender.interface.js';

@Injectable()
export class SesEmailSenderService implements EmailSender {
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

  async sendVerificationCode(input: VerificationCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildVerificationCodeEmailInput(input, resolveSesEmailConfig(this.settings)),
      input.abortSignal,
    );
  }

  async sendPasswordResetCode(input: PasswordResetMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildPasswordResetEmailInput(input, resolveSesEmailConfig(this.settings)),
      input.abortSignal,
    );
  }

  async sendPasswordChangeCode(input: PasswordChangeCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildPasswordChangeCodeEmailInput(input, resolveSesEmailConfig(this.settings)),
      input.abortSignal,
    );
  }

  async sendRecoveryEmailCode(input: RecoveryEmailCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildRecoveryEmailCodeEmailInput(input, resolveSesEmailConfig(this.settings)),
      input.abortSignal,
    );
  }

  async sendFindEmailCode(input: FindEmailCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildFindEmailCodeEmailInput(input, resolveSesEmailConfig(this.settings)),
      input.abortSignal,
    );
  }

  async sendPasswordChanged(input: PasswordChangedMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildPasswordChangedEmailInput(input, resolveSesEmailConfig(this.settings)),
    );
  }

  async sendLegalRevisionNotice(input: LegalRevisionNoticeMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildLegalRevisionNoticeEmailInput(input, resolveSesEmailConfig(this.settings)),
    );
  }

  private sendEmail(
    commandInput: SendEmailCommandInput,
    abortSignal?: AbortSignal,
  ): Promise<EmailSendReceipt> {
    return this.transport.send(commandInput, abortSignal);
  }
}

export function buildVerificationCodeEmailInput(
  input: VerificationCodeMailInput,
  config: ResolvedSesEmailConfig,
): SendEmailCommandInput {
  return buildSimpleEmailInput({
    toEmail: input.email,
    mail: renderAuthMail({
      kind: 'SIGNUP_VERIFICATION',
      code: input.code,
      expiresInSeconds: input.expiresInSeconds,
    }),
    config,
    correlationId: input.correlationId,
    mailKind: 'SIGNUP_VERIFICATION',
  });
}

export function buildPasswordResetEmailInput(
  input: PasswordResetMailInput,
  config: ResolvedSesEmailConfig,
): SendEmailCommandInput {
  return buildSimpleEmailInput({
    toEmail: input.email,
    mail: renderAuthMail({
      kind: 'PASSWORD_RESET_VERIFICATION',
      code: input.code,
      expiresInSeconds: input.expiresInSeconds,
    }),
    config,
    correlationId: input.correlationId,
    mailKind: 'PASSWORD_RESET_VERIFICATION',
  });
}

export function buildPasswordChangeCodeEmailInput(
  input: PasswordChangeCodeMailInput,
  config: ResolvedSesEmailConfig,
): SendEmailCommandInput {
  return buildSimpleEmailInput({
    toEmail: input.email,
    mail: renderAuthMail({
      kind: 'PASSWORD_CHANGE_VERIFICATION',
      code: input.code,
      expiresInSeconds: input.expiresInSeconds,
    }),
    config,
    correlationId: input.correlationId,
    mailKind: 'PASSWORD_CHANGE_VERIFICATION',
  });
}

export function buildRecoveryEmailCodeEmailInput(
  input: RecoveryEmailCodeMailInput,
  config: ResolvedSesEmailConfig,
): SendEmailCommandInput {
  return buildSimpleEmailInput({
    toEmail: input.email,
    mail: renderAuthMail({
      kind: 'RECOVERY_EMAIL_VERIFICATION',
      code: input.code,
      expiresInSeconds: input.expiresInSeconds,
    }),
    config,
    correlationId: input.correlationId,
    mailKind: 'RECOVERY_EMAIL_VERIFICATION',
  });
}

export function buildFindEmailCodeEmailInput(
  input: FindEmailCodeMailInput,
  config: ResolvedSesEmailConfig,
): SendEmailCommandInput {
  return buildSimpleEmailInput({
    toEmail: input.email,
    mail: renderAuthMail({
      kind: 'FIND_EMAIL_VERIFICATION',
      code: input.code,
      expiresInSeconds: input.expiresInSeconds,
    }),
    config,
    correlationId: input.correlationId,
    mailKind: 'FIND_EMAIL_VERIFICATION',
  });
}

export function buildPasswordChangedEmailInput(
  input: PasswordChangedMailInput,
  config: ResolvedSesEmailConfig,
): SendEmailCommandInput {
  return buildSimpleEmailInput({
    toEmail: input.email,
    mail: renderAuthMail({ kind: 'PASSWORD_CHANGED' }),
    config,
    correlationId: input.correlationId,
    mailKind: 'PASSWORD_CHANGED',
  });
}

export function buildLegalRevisionNoticeEmailInput(
  input: LegalRevisionNoticeMailInput,
  config: ResolvedSesEmailConfig,
): SendEmailCommandInput {
  return buildSimpleEmailInput({
    toEmail: input.email,
    mail: renderAuthMail(
      legalRevisionNoticeMailInput({
        documentKind: input.documentKind,
        appliesFrom: input.appliesFrom,
        changeSummary: input.changeSummary,
      }),
    ),
    config,
    correlationId: input.correlationId,
    mailKind: 'LEGAL_REVISION_NOTICE',
  });
}

function buildSimpleEmailInput(input: {
  toEmail: string;
  mail: RenderedMail;
  config: ResolvedSesEmailConfig;
  correlationId?: string;
  mailKind: string;
}): SendEmailCommandInput {
  return buildSesMailInput({
    toEmail: input.toEmail,
    mail: input.mail,
    config: input.config,
    tags: [
      { name: 'auth-mail-kind', value: input.mailKind },
      ...(input.correlationId ? [{ name: 'auth-outbox-id', value: input.correlationId }] : []),
    ],
  });
}
