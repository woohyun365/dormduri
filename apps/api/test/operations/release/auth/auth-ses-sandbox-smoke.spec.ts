import { describe, expect, it, vi } from 'vitest';
import type { EmailSender } from '../../../../src/auth/adapters/email/email-sender.interface.js';
import { SesEmailSenderError } from '../../../../src/auth/adapters/email/ses-email-error.js';
import {
  parseAuthSesSmokeArgs,
  resolveAuthSesSmokeSettings,
  runAuthSesSandboxSmoke,
} from './auth-ses-sandbox-smoke.js';

const settings = {
  region: 'ap-northeast-2',
  fromEmail: 'no-reply@example.com',
  fromName: 'KNU Roommate',
  replyToEmail: null,
  configurationSet: 'dormduri-staging',
  recipient: 'success@simulator.amazonses.com',
};

describe('auth SES sandbox smoke', () => {
  it('SES provider, Configuration Set과 recipient가 모두 있어야 실행된다', () => {
    expect(() => resolveAuthSesSmokeSettings({ EMAIL_PROVIDER: 'stub' })).toThrow(
      'EMAIL_PROVIDER=ses is required',
    );
    expect(() =>
      resolveAuthSesSmokeSettings({
        EMAIL_PROVIDER: 'ses',
        SES_REGION: 'ap-northeast-2',
        SES_FROM_EMAIL: 'no-reply@example.com',
      }),
    ).toThrow('configurationSet, recipient');
  });

  it('dry-run은 provider를 호출하지 않고 설정 경계만 확인한다', async () => {
    const sender = { sendPasswordChanged: vi.fn() };

    await expect(
      runAuthSesSandboxSmoke({ settings, dryRun: true, sender: sender as never }),
    ).resolves.toEqual({
      status: 'dry-run',
      configurationSetEnabled: true,
      kinds: ['PASSWORD_CHANGED'],
    });
    expect(sender.sendPasswordChanged).not.toHaveBeenCalled();
  });

  it('실제 smoke 결과는 recipient 없이 bounded acceptance 정보만 반환한다', async () => {
    const sender = {
      sendPasswordChanged: vi.fn().mockResolvedValue({ providerMessageId: 'message-id' }),
    };

    const result = await runAuthSesSandboxSmoke({
      settings,
      dryRun: false,
      sender: sender as never,
    });

    expect(result).toEqual({
      status: 'accepted',
      configurationSetEnabled: true,
      mails: [{ kind: 'PASSWORD_CHANGED', providerMessageIdPresent: true }],
    });
    expect(JSON.stringify(result)).not.toContain(settings.recipient);
  });

  it('--recipient는 env 수신자 대신 Owner 확인 주소로 보낸다', () => {
    const env = {
      EMAIL_PROVIDER: 'ses',
      SES_REGION: 'ap-northeast-2',
      SES_FROM_EMAIL: 'no-reply@example.com',
      SES_CONFIGURATION_SET: 'dormduri-staging',
      AUTH_SES_SMOKE_RECIPIENT: 'success@simulator.amazonses.com',
    };

    expect(resolveAuthSesSmokeSettings(env).recipient).toBe('success@simulator.amazonses.com');
    expect(resolveAuthSesSmokeSettings(env, 'owner@example.com').recipient).toBe(
      'owner@example.com',
    );
    expect(
      resolveAuthSesSmokeSettings({ ...env, AUTH_SES_SMOKE_RECIPIENT: '' }, 'owner@example.com')
        .recipient,
    ).toBe('owner@example.com');
  });

  it.each([
    [['--', '--dry-run'], { dryRun: true, kinds: ['changed'], recipient: null }],
    [['--kind', 'all'], { dryRun: false, kinds: ['signup', 'reset', 'changed'], recipient: null }],
    [
      ['--kind', 'reset,signup,reset', '--recipient', ' owner@example.com '],
      { dryRun: false, kinds: ['reset', 'signup'], recipient: 'owner@example.com' },
    ],
  ])('인자 %j를 종류와 수신자로 읽는다', (argv, expected) => {
    expect(parseAuthSesSmokeArgs(argv)).toEqual(expected);
  });

  it.each([[['--kind', 'revision']], [['--kind', '']], [['--to', 'owner@example.com']], [['x']]])(
    '모르는 종류·option·위치 인자 %j는 거부한다',
    (argv) => {
      expect(() => parseAuthSesSmokeArgs(argv)).toThrow();
    },
  );

  it('세 종류를 차례로 보내고 결과에 수신자와 code를 남기지 않는다', async () => {
    const sender = {
      sendVerificationCode: vi
        .fn<EmailSender['sendVerificationCode']>()
        .mockResolvedValue({ providerMessageId: 'm-1' }),
      sendPasswordResetCode: vi
        .fn<EmailSender['sendPasswordResetCode']>()
        .mockResolvedValue({ providerMessageId: 'm-2' }),
      sendPasswordChanged: vi.fn().mockResolvedValue({ providerMessageId: null }),
      sendPasswordChangeCode: vi.fn(),
      sendRecoveryEmailCode: vi.fn(),
      sendFindEmailCode: vi.fn(),
      sendLegalRevisionNotice: vi.fn(),
    };

    const result = await runAuthSesSandboxSmoke({
      settings,
      dryRun: false,
      kinds: ['signup', 'reset', 'changed'],
      sender,
    });

    expect(result).toEqual({
      status: 'accepted',
      configurationSetEnabled: true,
      mails: [
        { kind: 'SIGNUP_VERIFICATION', providerMessageIdPresent: true },
        { kind: 'PASSWORD_RESET_VERIFICATION', providerMessageIdPresent: true },
        { kind: 'PASSWORD_CHANGED', providerMessageIdPresent: false },
      ],
    });
    const signup = sender.sendVerificationCode.mock.calls[0]?.[0];
    const reset = sender.sendPasswordResetCode.mock.calls[0]?.[0];
    expect(signup).toMatchObject({ email: settings.recipient, expiresInSeconds: 600 });
    expect(signup?.code).toMatch(/^\d{6}$/u);
    expect(reset?.code).toMatch(/^\d{6}$/u);
    expect(sender.sendPasswordChanged).toHaveBeenCalledWith({
      email: settings.recipient,
      correlationId: 'auth-ses-sandbox-smoke-changed',
    });
    const output = JSON.stringify(result);
    expect(output).not.toContain(settings.recipient);
    expect(output).not.toContain(signup?.code);
    expect(output).not.toContain(reset?.code);
  });

  it('중간 실패는 그 종류와 앞서 접수된 수, bounded category만 남기고 멈춘다', async () => {
    const sender = {
      sendVerificationCode: vi.fn().mockResolvedValue({ providerMessageId: 'm-1' }),
      sendPasswordResetCode: vi
        .fn()
        .mockRejectedValue(
          new SesEmailSenderError('MESSAGE_REJECTED', 'raw provider detail', false),
        ),
      sendPasswordChanged: vi.fn(),
      sendPasswordChangeCode: vi.fn(),
      sendRecoveryEmailCode: vi.fn(),
      sendFindEmailCode: vi.fn(),
      sendLegalRevisionNotice: vi.fn(),
    };

    const result = await runAuthSesSandboxSmoke({
      settings,
      dryRun: false,
      kinds: ['signup', 'reset', 'changed'],
      sender,
    });

    expect(result).toEqual({
      status: 'failed',
      kind: 'PASSWORD_RESET_VERIFICATION',
      category: 'MESSAGE_REJECTED',
      acceptedBefore: 1,
    });
    expect(sender.sendPasswordChanged).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('raw provider detail');
  });
});
