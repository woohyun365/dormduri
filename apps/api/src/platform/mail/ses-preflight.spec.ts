import {
  GetAccountCommand,
  GetConfigurationSetCommand,
  GetEmailIdentityCommand,
} from '@aws-sdk/client-sesv2';
import type { ConfigType } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type emailConfig from './email.config.js';
import { runSesPreflight, type SesPreflightClient } from './ses-preflight.js';

const settings = {
  provider: 'ses',
  ses: {
    region: 'ap-northeast-2',
    fromEmail: 'no-reply@dormduri.example',
    fromName: '돔두리',
    replyToEmail: 'support@dormduri.example',
    configurationSet: 'dormduri-production',
    credentialsFile: '/run/aws/dormduri-api-ses/credentials.json',
  },
} satisfies ConfigType<typeof emailConfig>;

type Reply = Record<string, unknown> | Error;

function client(replies: { account?: Reply; configurationSet?: Reply; identity?: Reply }) {
  const send = vi.fn((command: unknown) => {
    const reply =
      command instanceof GetAccountCommand
        ? (replies.account ?? { SendingEnabled: true, ProductionAccessEnabled: true })
        : command instanceof GetConfigurationSetCommand
          ? (replies.configurationSet ?? { SendingOptions: { SendingEnabled: true } })
          : command instanceof GetEmailIdentityCommand
            ? (replies.identity ?? { VerifiedForSendingStatus: true })
            : new Error('unexpected command');
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
  });
  return { send } as unknown as SesPreflightClient;
}

function sendSpy(fake: SesPreflightClient) {
  return (fake as unknown as { send: ReturnType<typeof vi.fn> }).send;
}

function notFound(message: string) {
  return Object.assign(new Error(message), {
    name: 'NotFoundException',
    $metadata: { httpStatusCode: 404 },
  });
}

describe('runSesPreflight', () => {
  it('passes when the account sends, the configuration set exists and the sender domain is verified', async () => {
    const fake = client({});
    const result = await runSesPreflight(settings, fake, { production: true });

    expect(result.ok).toBe(true);
    expect(result.lines).toEqual([
      'MAIL_CONFIG check=credentials result=ok source=file',
      'MAIL_CONFIG check=account result=ok sending=enabled productionAccess=yes',
      'MAIL_CONFIG check=configuration-set result=ok',
      'MAIL_CONFIG check=sender-domain result=ok',
    ]);
    const identity = sendSpy(fake)
      .mock.calls.map((call): unknown => call[0])
      .find(
        (command): command is GetEmailIdentityCommand => command instanceof GetEmailIdentityCommand,
      );
    expect(identity?.input).toEqual({ EmailIdentity: 'dormduri.example' });
  });

  it('fails when a production run has no credential file, before any SES call', async () => {
    const fake = client({});
    const result = await runSesPreflight(
      { ...settings, ses: { ...settings.ses, credentialsFile: null } },
      fake,
      { production: true },
    );

    expect(result.ok).toBe(false);
    expect(result.lines).toEqual([
      'MAIL_CONFIG check=credentials result=failed reason=missing-file',
    ]);
    expect(sendSpy(fake)).not.toHaveBeenCalled();
  });

  it('names the SES error with status and a fixed hint when the configuration set is not in the account the credential reaches', async () => {
    const result = await runSesPreflight(
      settings,
      client({
        configurationSet: notFound('Configuration set <dormduri-production> does not exist.'),
      }),
      { production: true },
    );

    expect(result.ok).toBe(false);
    expect(result.lines).toContain(
      'MAIL_CONFIG check=configuration-set result=failed category=CONFIG_INVALID providerError=NotFoundException httpStatus=404 hint=configuration-set-missing',
    );
  });

  it.each([
    [
      'account',
      { account: { SendingEnabled: false, ProductionAccessEnabled: true } },
      'reason=sending-disabled',
    ],
    [
      'configuration-set',
      { configurationSet: { SendingOptions: { SendingEnabled: false } } },
      'reason=sending-disabled',
    ],
    ['sender-domain', { identity: { VerifiedForSendingStatus: false } }, 'reason=not-verified'],
  ] as const)(
    'fails the %s check on a SES answer that blocks sending',
    async (check, replies, reason) => {
      const result = await runSesPreflight(settings, client(replies), { production: true });

      expect(result.ok).toBe(false);
      expect(result.lines).toContain(`MAIL_CONFIG check=${check} result=failed ${reason}`);
    },
  );

  it('writes no address, account number or ARN even when SES puts them in its message', async () => {
    const result = await runSesPreflight(
      settings,
      client({
        identity: Object.assign(
          new Error(
            'User arn:aws:sts::123456789012:assumed-role/x/y is not authorized for no-reply@dormduri.example',
          ),
          { name: 'AccessDeniedException', $metadata: { httpStatusCode: 403 } },
        ),
      }),
      { production: true },
    );

    expect(result.ok).toBe(false);
    expect(result.lines.join('\n')).not.toMatch(/@|arn:|123456789012|dormduri\.example/u);
  });

  it('skips the configuration set check when none is configured outside production', async () => {
    const result = await runSesPreflight(
      { ...settings, ses: { ...settings.ses, configurationSet: null, credentialsFile: null } },
      client({}),
      { production: false },
    );

    expect(result.ok).toBe(true);
    expect(result.lines).toContain('MAIL_CONFIG check=credentials result=ok source=default-chain');
    expect(result.lines).toContain('MAIL_CONFIG check=configuration-set result=skipped');
  });

  it('ends each SES call at its time limit and reports a failed check instead of waiting', async () => {
    const silent = {
      send: vi.fn(
        (_command: unknown, options?: { abortSignal?: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            options?.abortSignal?.addEventListener('abort', () =>
              reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })),
            );
          }),
      ),
    } as unknown as SesPreflightClient;

    const result = await runSesPreflight(settings, silent, { production: true, callTimeoutMs: 20 });

    expect(result.ok).toBe(false);
    for (const check of ['account', 'configuration-set', 'sender-domain']) {
      expect(result.lines).toContain(
        `MAIL_CONFIG check=${check} result=failed category=TRANSIENT providerError=AbortError httpStatus=none hint=timeout`,
      );
    }
  });
});
