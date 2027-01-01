import {
  SESv2Client,
  SendEmailCommand,
  type SendEmailCommandInput,
  type SendEmailCommandOutput,
} from '@aws-sdk/client-sesv2';
import type { ConfigType } from '@nestjs/config';
import type emailConfig from './email.config.js';
import { sesCredentialsFromFile, type SesCredentialsFileOptions } from './ses-credentials-file.js';
import { SesEmailSenderError, toSesEmailSenderError } from './ses-email-error.js';

const UTF8 = 'UTF-8';
const ENCODED_WORD_PREFIX = '=?UTF-8?B?';
const ENCODED_WORD_SUFFIX = '?=';
// RFC 2047 caps an encoded-word at 75 chars. 63 chars remain after the 12 framing chars, and the
// largest whole base64 block count that fits is 15 blocks (60 chars), which carries 45 bytes.
const MAX_ENCODED_WORD_BYTES = 45;
const MAX_TAG_VALUE_LENGTH = 256;
const PRINTABLE_ASCII_ONLY = /^[\x20-\x7e]*$/u;

export const SES_EMAIL_CLIENT = Symbol('SES_EMAIL_CLIENT');

export interface SesEmailClient {
  send(
    command: SendEmailCommand,
    options?: { abortSignal: AbortSignal },
  ): Promise<SendEmailCommandOutput>;
}

export interface ResolvedSesEmailConfig {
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

/** One mail as the provider takes it. */
export interface RenderedMail {
  subject: string;
  html: string;
  text: string;
}

export interface MailSendReceipt {
  providerMessageId: string | null;
}

/** Sends built commands with one lazily created client, and maps every failure to a bounded category. */
export class SesMailTransport {
  private client: SesEmailClient | null = null;

  constructor(
    private readonly settings: ConfigType<typeof emailConfig>,
    private readonly clientOverride?: SesEmailClient,
  ) {}

  /** An aborted signal ends the request on its way and the retries the client makes on its own (three tries in all). */
  async send(
    commandInput: SendEmailCommandInput,
    abortSignal?: AbortSignal,
  ): Promise<MailSendReceipt> {
    try {
      const client = this.getClient(resolveSesEmailConfig(this.settings));
      const command = new SendEmailCommand(commandInput);
      const output = await (abortSignal
        ? client.send(command, { abortSignal })
        : client.send(command));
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

// The HTML and text parts carry the same words. No open or click tracking is set here; the
// configuration set keeps both off (infra/aws/ses-setup-checklist.md).
export function buildSesMailInput(input: {
  toEmail: string;
  mail: RenderedMail;
  config: ResolvedSesEmailConfig;
  /** Message tags, in order. No tag carries an address or a member id. */
  tags: readonly { name: string; value: string }[];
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
  if (input.tags.length > 0) {
    commandInput.EmailTags = input.tags.map(({ name, value }) => ({
      Name: name,
      Value: value.slice(0, MAX_TAG_VALUE_LENGTH),
    }));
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
