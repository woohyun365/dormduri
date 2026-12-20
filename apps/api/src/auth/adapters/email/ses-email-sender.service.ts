import {
  SESv2Client,
  SendEmailCommand,
  type SendEmailCommandInput,
  type SendEmailCommandOutput,
} from '@aws-sdk/client-sesv2';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { legalRevisionNoticeMailInput } from '../../mail/auth-mail-legal-notice.js';
import { renderAuthMail, type RenderedAuthMail } from '../../mail/auth-mail-render.js';
import emailConfig from './email.config.js';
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
import { sesCredentialsFromFile, type SesCredentialsFileOptions } from './ses-credentials-file.js';
import { SesEmailSenderError, toSesEmailSenderError } from './ses-email-error.js';

const UTF8 = 'UTF-8';
const ENCODED_WORD_PREFIX = '=?UTF-8?B?';
const ENCODED_WORD_SUFFIX = '?=';
// RFC 2047 caps an encoded-word at 75 chars. 63 chars remain after the 12 framing chars, and the
// largest whole base64 block count that fits is 15 blocks (60 chars), which carries 45 bytes.
const MAX_ENCODED_WORD_BYTES = 45;
const PRINTABLE_ASCII_ONLY = /^[\x20-\x7e]*$/u;

export const SES_EMAIL_CLIENT = Symbol('SES_EMAIL_CLIENT');

export interface SesEmailClient {
  send(command: SendEmailCommand): Promise<SendEmailCommandOutput>;
}

interface ResolvedSesEmailConfig {
  region: string;
  fromEmail: string;
  fromName: string | null;
  replyToEmail: string | null;
  configurationSet: string | null;
  credentialsFile: string | null;
}

// Production passes SES_CREDENTIALS_FILE: the client signs only with that short-lived credential and never falls
// through the default provider chain (which inside the user host container reaches no credential of ours).
export function createSesEmailClient(
  config: Pick<ResolvedSesEmailConfig, 'region' | 'credentialsFile'>,
  fileOptions?: SesCredentialsFileOptions,
): SESv2Client {
  return new SESv2Client({
    region: config.region,
    ...(config.credentialsFile
      ? { credentials: sesCredentialsFromFile(config.credentialsFile, fileOptions) }
      : {}),
  });
}

@Injectable()
export class SesEmailSenderService implements EmailSender {
  private client: SesEmailClient | null = null;

  constructor(
    @Inject(emailConfig.KEY)
    private readonly settings: ConfigType<typeof emailConfig>,
    @Optional()
    @Inject(SES_EMAIL_CLIENT)
    private readonly clientOverride?: SesEmailClient,
  ) {}

  async sendVerificationCode(input: VerificationCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildVerificationCodeEmailInput(input, resolveSesEmailConfig(this.settings)),
    );
  }

  async sendPasswordResetCode(input: PasswordResetMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildPasswordResetEmailInput(input, resolveSesEmailConfig(this.settings)),
    );
  }

  async sendPasswordChangeCode(input: PasswordChangeCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildPasswordChangeCodeEmailInput(input, resolveSesEmailConfig(this.settings)),
    );
  }

  async sendRecoveryEmailCode(input: RecoveryEmailCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildRecoveryEmailCodeEmailInput(input, resolveSesEmailConfig(this.settings)),
    );
  }

  async sendFindEmailCode(input: FindEmailCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendEmail(
      buildFindEmailCodeEmailInput(input, resolveSesEmailConfig(this.settings)),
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

  private async sendEmail(commandInput: SendEmailCommandInput): Promise<EmailSendReceipt> {
    try {
      const output = await this.getClient(resolveSesEmailConfig(this.settings)).send(
        new SendEmailCommand(commandInput),
      );
      return { providerMessageId: output.MessageId?.trim() || null };
    } catch (error) {
      throw toSesEmailSenderError(error);
    }
  }

  private getClient(config: ResolvedSesEmailConfig): SesEmailClient {
    if (this.clientOverride) {
      return this.clientOverride;
    }

    this.client ??= createSesEmailClient(config);
    return this.client;
  }
}

export function resolveSesEmailConfig(
  settings: ConfigType<typeof emailConfig>,
): ResolvedSesEmailConfig {
  const region = settings.ses.region?.trim();
  const fromEmail = settings.ses.fromEmail?.trim();

  if (settings.provider !== 'ses' || !region || !fromEmail) {
    throw new SesEmailSenderError('CONFIG_INVALID', 'SES email provider config is invalid.');
  }

  return {
    region,
    fromEmail,
    fromName: settings.ses.fromName?.trim() || null,
    replyToEmail: settings.ses.replyToEmail?.trim() || null,
    configurationSet: settings.ses.configurationSet?.trim() || null,
    credentialsFile: settings.ses.credentialsFile?.trim() || null,
  };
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

// The HTML and text parts carry the same words. No open or click tracking is set here; the
// configuration set keeps both off (infra/aws/ses-setup-checklist.md).
function buildSimpleEmailInput(input: {
  toEmail: string;
  mail: RenderedAuthMail;
  config: ResolvedSesEmailConfig;
  correlationId?: string;
  mailKind?: string;
}): SendEmailCommandInput {
  const commandInput: SendEmailCommandInput = {
    FromEmailAddress: formatFromAddress(input.config),
    Destination: {
      ToAddresses: [input.toEmail],
    },
    Content: {
      Simple: {
        Subject: {
          Charset: UTF8,
          Data: input.mail.subject,
        },
        Body: {
          Html: {
            Charset: UTF8,
            Data: input.mail.html,
          },
          Text: {
            Charset: UTF8,
            Data: input.mail.text,
          },
        },
      },
    },
  };

  if (input.config.replyToEmail) {
    commandInput.ReplyToAddresses = [input.config.replyToEmail];
  }

  if (input.config.configurationSet) {
    commandInput.ConfigurationSetName = input.config.configurationSet;
  }
  if (input.mailKind) {
    commandInput.EmailTags = [
      { Name: 'auth-mail-kind', Value: input.mailKind },
      ...(input.correlationId
        ? [{ Name: 'auth-outbox-id', Value: input.correlationId.slice(0, 256) }]
        : []),
    ];
  }

  return commandInput;
}

function formatFromAddress(config: ResolvedSesEmailConfig) {
  if (!config.fromName) {
    return config.fromEmail;
  }

  return `${formatDisplayName(config.fromName)} <${config.fromEmail}>`;
}

function formatDisplayName(displayName: string) {
  return PRINTABLE_ASCII_ONLY.test(displayName)
    ? quoteDisplayName(displayName)
    : encodeDisplayNameAsEncodedWords(displayName);
}

// SES needs MIME encoded-words for a non-ASCII display name. Iterating by code point keeps every
// word decodable on its own; RFC 2047 ignores the whitespace between adjacent encoded-words.
function encodeDisplayNameAsEncodedWords(displayName: string) {
  const words: Buffer[] = [];
  let current: Buffer = Buffer.alloc(0);

  for (const character of displayName) {
    const bytes = Buffer.from(character, 'utf8');
    if (current.length + bytes.length > MAX_ENCODED_WORD_BYTES) {
      words.push(current);
      current = bytes;
    } else {
      current = Buffer.concat([current, bytes]);
    }
  }
  words.push(current);

  return words
    .map((word) => `${ENCODED_WORD_PREFIX}${word.toString('base64')}${ENCODED_WORD_SUFFIX}`)
    .join(' ');
}

function quoteDisplayName(displayName: string) {
  return `"${displayName.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}
