import { randomInt } from 'node:crypto';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import type { EmailSender } from '../../../../src/auth/adapters/email/email-sender.interface.js';
import { SesEmailSenderError } from '../../../../src/auth/adapters/email/ses-email-error.js';
import { SesEmailSenderService } from '../../../../src/auth/adapters/email/ses-email-sender.service.js';

// The SES sandbox smoke sends the auth mails through the production sender: the password change
// notice by default (the simulator check), or the signup and reset code mails and the notice to the
// Owner's own address for the inbox check (--kind all --recipient <address>). The output carries no
// recipient, code or raw provider error.
export const AUTH_SES_SMOKE_KINDS = ['signup', 'reset', 'changed'] as const;
export type AuthSesSmokeKind = (typeof AUTH_SES_SMOKE_KINDS)[number];

const SMOKE_CODE_TTL_SECONDS = 600;
const mailKindOf = {
  signup: 'SIGNUP_VERIFICATION',
  reset: 'PASSWORD_RESET_VERIFICATION',
  changed: 'PASSWORD_CHANGED',
} as const satisfies Record<AuthSesSmokeKind, string>;

export type AuthSesSmokeResult =
  | { status: 'dry-run'; configurationSetEnabled: true; kinds: string[] }
  | {
      status: 'accepted';
      configurationSetEnabled: true;
      mails: { kind: string; providerMessageIdPresent: boolean }[];
    }
  | { status: 'failed'; kind?: string; category: string; acceptedBefore?: number };

type AuthSesSmokeSettings = {
  region: string;
  fromEmail: string;
  fromName: string | null;
  replyToEmail: string | null;
  configurationSet: string;
  recipient: string;
};

export type AuthSesSmokeOptions = {
  dryRun: boolean;
  kinds: AuthSesSmokeKind[];
  recipient: string | null;
};

export function parseAuthSesSmokeArgs(argv: string[]): AuthSesSmokeOptions {
  const { values } = parseArgs({
    // `pnpm auth:ses:smoke -- --dry-run` may pass the separator through.
    args: argv[0] === '--' ? argv.slice(1) : argv,
    options: {
      'dry-run': { type: 'boolean', default: false },
      kind: { type: 'string', default: 'changed' },
      recipient: { type: 'string' },
    },
    strict: true,
    allowPositionals: false,
  });
  const requested = values.kind === 'all' ? [...AUTH_SES_SMOKE_KINDS] : values.kind.split(',');
  const kinds = requested.map((kind) => kind.trim());
  const unknown = kinds.filter(
    (kind) => !(AUTH_SES_SMOKE_KINDS as readonly string[]).includes(kind),
  );
  if (kinds.length === 0 || unknown.length > 0) {
    throw new Error(`--kind takes all or ${AUTH_SES_SMOKE_KINDS.join(',')}`);
  }
  return {
    dryRun: values['dry-run'],
    kinds: [...new Set(kinds)] as AuthSesSmokeKind[],
    recipient: values.recipient?.trim() || null,
  };
}

export function resolveAuthSesSmokeSettings(
  env: NodeJS.ProcessEnv,
  recipient: string | null = null,
): AuthSesSmokeSettings {
  if (env.EMAIL_PROVIDER?.trim().toLowerCase() !== 'ses') {
    throw new Error('EMAIL_PROVIDER=ses is required');
  }

  const settings: AuthSesSmokeSettings = {
    region: env.SES_REGION?.trim() ?? '',
    fromEmail: env.SES_FROM_EMAIL?.trim() ?? '',
    fromName: env.SES_FROM_NAME?.trim() || null,
    replyToEmail: env.SES_REPLY_TO_EMAIL?.trim() || null,
    configurationSet: env.SES_CONFIGURATION_SET?.trim() ?? '',
    recipient: recipient ?? env.AUTH_SES_SMOKE_RECIPIENT?.trim() ?? '',
  };
  const missing = Object.entries(settings)
    .filter(
      ([key, value]) =>
        ['region', 'fromEmail', 'configurationSet', 'recipient'].includes(key) && !value,
    )
    .map(([key]) => key);
  if (missing.length > 0) {
    throw new Error(`missing required SES smoke settings: ${missing.join(', ')}`);
  }

  return settings;
}

function sendSmokeMail(sender: EmailSender, kind: AuthSesSmokeKind, email: string) {
  const correlationId = `auth-ses-sandbox-smoke-${kind}`;
  switch (kind) {
    case 'signup':
      return sender.sendVerificationCode({
        email,
        code: smokeCode(),
        expiresInSeconds: SMOKE_CODE_TTL_SECONDS,
        correlationId,
      });
    case 'reset':
      return sender.sendPasswordResetCode({
        email,
        code: smokeCode(),
        expiresInSeconds: SMOKE_CODE_TTL_SECONDS,
        correlationId,
      });
    case 'changed':
      return sender.sendPasswordChanged({ email, correlationId });
  }
}

// A display-only code: no verification record holds it, so it opens nothing.
function smokeCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export async function runAuthSesSandboxSmoke(input: {
  settings: AuthSesSmokeSettings;
  dryRun: boolean;
  kinds?: AuthSesSmokeKind[];
  sender?: EmailSender;
}): Promise<AuthSesSmokeResult> {
  const kinds = input.kinds ?? ['changed'];
  if (input.dryRun) {
    return {
      status: 'dry-run',
      configurationSetEnabled: true,
      kinds: kinds.map((kind) => mailKindOf[kind]),
    };
  }

  const sender =
    input.sender ??
    new SesEmailSenderService({
      provider: 'ses',
      ses: {
        region: input.settings.region,
        fromEmail: input.settings.fromEmail,
        fromName: input.settings.fromName,
        replyToEmail: input.settings.replyToEmail,
        configurationSet: input.settings.configurationSet,
      },
    } as never);

  const mails: { kind: string; providerMessageIdPresent: boolean }[] = [];
  for (const kind of kinds) {
    try {
      const receipt = await sendSmokeMail(sender, kind, input.settings.recipient);
      mails.push({
        kind: mailKindOf[kind],
        providerMessageIdPresent: Boolean(receipt.providerMessageId),
      });
    } catch (error) {
      return {
        status: 'failed',
        kind: mailKindOf[kind],
        category: error instanceof SesEmailSenderError ? error.providerErrorCategory : 'UNKNOWN',
        acceptedBefore: mails.length,
      };
    }
  }
  return { status: 'accepted', configurationSetEnabled: true, mails };
}

async function main() {
  try {
    const options = parseAuthSesSmokeArgs(process.argv.slice(2));
    const settings = resolveAuthSesSmokeSettings(process.env, options.recipient);
    const result = await runAuthSesSandboxSmoke({
      settings,
      dryRun: options.dryRun,
      kinds: options.kinds,
    });
    const output = JSON.stringify(result);
    if (result.status === 'failed') {
      console.error(output);
      process.exitCode = 1;
      return;
    }
    console.log(output);
  } catch {
    console.error(JSON.stringify({ status: 'failed', category: 'CONFIG_INVALID' }));
    process.exitCode = 64;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
