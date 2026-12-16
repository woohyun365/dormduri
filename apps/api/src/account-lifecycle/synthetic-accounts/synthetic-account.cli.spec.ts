import { describe, expect, it, vi } from 'vitest';
import { SyntheticAccountCommandError } from './synthetic-account.commands.js';
import { runSyntheticAccountCli, type SyntheticAccountCliDeps } from './synthetic-account.cli.js';

const EMAIL = 'success+k3v9q2m7x1z8w4r6t0y5@simulator.amazonses.com';
const HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$MWixdBrCJzdfkLsFr93j5g$28iUudH+D3OHVyH1ygvinFZfjeIFtau/TfZA+K8zDIA';

function harness(
  overrides: { passwords?: string[]; currentHash?: boolean; hashResult?: string | null } = {},
) {
  const passwords = [...(overrides.passwords ?? [])];
  const out: string[] = [];
  const err: string[] = [];
  const service = {
    create: vi.fn().mockResolvedValue({ userId: 'user-1' }),
    resetPassword: vi.fn().mockResolvedValue({ userId: 'user-1' }),
  };
  const close = vi.fn().mockResolvedValue(undefined);
  const openService = vi.fn().mockResolvedValue({ service, close });
  const hashOperatorPassword = vi
    .fn()
    .mockResolvedValue(overrides.hashResult === undefined ? HASH : overrides.hashResult);
  const deps: SyntheticAccountCliDeps = {
    readHiddenLine: vi.fn(() => Promise.resolve(passwords.shift() ?? '')),
    hasher: { hashOperatorPassword, isCurrentParameterHash: () => overrides.currentHash ?? true },
    openService,
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
  };
  return { deps, out, err, service, close, openService, hashOperatorPassword };
}

describe('synthetic account CLI', () => {
  it('hash prints only the hash of a password typed twice the same', async () => {
    const strong = 'Q7m!x2Lp9#vR4tZ8kW1n';
    const h = harness({ passwords: [strong, strong] });

    await expect(runSyntheticAccountCli(['hash'], h.deps)).resolves.toBe(0);

    expect(h.out).toEqual([HASH]);
    expect(h.hashOperatorPassword).toHaveBeenCalledWith(strong);
    expect([...h.out, ...h.err].join('\n')).not.toContain(strong);
    expect(h.openService).not.toHaveBeenCalled();
  });

  it.each([
    ['다른 두 입력', ['Q7m!x2Lp9#vR4tZ8kW1n', 'Q7m!x2Lp9#vR4tZ8kW1m'], 'MISMATCH'],
    ['20자 미만', ['short-password-19ch', 'short-password-19ch'], 'LENGTH'],
  ])('hash refuses %s without printing a hash', async (_name, passwords, reason) => {
    const h = harness({ passwords });

    await expect(runSyntheticAccountCli(['hash'], h.deps)).resolves.toBe(64);

    expect(h.out).toEqual([]);
    expect(h.err.join('\n')).toContain(reason);
    expect(h.err.join('\n')).not.toContain(passwords[0]);
  });

  it('hash refuses a password Auth would not take as a new password', async () => {
    const spaced = 'Q7m!x2Lp9 vR4tZ8kW1n0';
    const h = harness({ passwords: [spaced, spaced], hashResult: null });

    await expect(runSyntheticAccountCli(['hash'], h.deps)).resolves.toBe(64);
    expect(h.out).toEqual([]);
    expect(h.err).toEqual([
      JSON.stringify({ event: 'synthetic_account_hash_refused', reason: 'PASSWORD_POLICY' }),
    ]);
  });

  it.each([
    ['web-smoke', 'SYNTHETIC_UNATTENDED', '운영자점검1'],
    ['api-smoke', 'SYNTHETIC_UNATTENDED', '운영자점검2'],
    ['cron', 'SYNTHETIC_UNATTENDED', '운영자점검3'],
    ['owner-check', 'SYNTHETIC_OWNER_CHECK', '운영자점검4'],
  ])(
    'create %s maps the slot to its kind and nickname and prints no address or hash',
    async (slot, kind, nickname) => {
      const h = harness();

      await expect(
        runSyntheticAccountCli(
          ['create', '--slot', slot, '--email', EMAIL, '--hash', HASH],
          h.deps,
        ),
      ).resolves.toBe(0);

      expect(h.service.create).toHaveBeenCalledWith({
        kind,
        email: EMAIL,
        nickname,
        gender: 'M',
        campus: 'CHUNCHEON',
        collegeCode: 'CHUNCHEON_IT',
        birthYear: 2000,
        passwordHash: HASH,
      });
      expect(h.out).toEqual([JSON.stringify({ event: 'synthetic_account_created', slot })]);
      expect([...h.out, ...h.err].join('\n')).not.toMatch(/simulator|argon2/);
      expect(h.close).toHaveBeenCalledOnce();
    },
  );

  it.each([
    [
      'label 20자 미만',
      [
        'create',
        '--slot',
        'cron',
        '--email',
        'success+short@simulator.amazonses.com',
        '--hash',
        HASH,
      ],
    ],
    [
      'label 없음',
      ['create', '--slot', 'cron', '--email', 'success@simulator.amazonses.com', '--hash', HASH],
    ],
    [
      'simulator 밖 주소',
      ['create', '--slot', 'cron', '--email', 'k3v9q2m7x1z8w4r6t0y5@kangwon.ac.kr', '--hash', HASH],
    ],
    ['모르는 slot', ['create', '--slot', 'member', '--email', EMAIL, '--hash', HASH]],
    ['slot 없음', ['create', '--email', EMAIL, '--hash', HASH]],
    ['hash 없음', ['create', '--slot', 'cron', '--email', EMAIL]],
    [
      '모르는 option',
      ['create', '--slot', 'cron', '--email', EMAIL, '--hash', HASH, '--password', 'x'],
    ],
    ['reset의 slot', ['reset-password', '--slot', 'cron', '--email', EMAIL, '--hash', HASH]],
    ['hash 뒤 인자', ['hash', 'extra']],
    ['모르는 하위 명령', ['delete', '--email', EMAIL]],
    ['하위 명령 없음', []],
  ])('refuses input (%s) before opening the database', async (_name, argv) => {
    const h = harness();

    await expect(runSyntheticAccountCli(argv, h.deps)).resolves.toBe(64);

    expect(h.openService).not.toHaveBeenCalled();
    expect(h.out).toEqual([]);
  });

  it('refuses a hash made with other parameters before opening the database', async () => {
    const h = harness({ currentHash: false });

    await expect(
      runSyntheticAccountCli(
        ['create', '--slot', 'cron', '--email', EMAIL, '--hash', HASH],
        h.deps,
      ),
    ).resolves.toBe(64);

    expect(h.err).toEqual([
      JSON.stringify({ event: 'synthetic_account_refused', reason: 'PASSWORD_HASH_PARAMETERS' }),
    ]);
    expect(h.openService).not.toHaveBeenCalled();
  });

  it('reset-password sets the new hash and prints no address or hash', async () => {
    const h = harness();

    await expect(
      runSyntheticAccountCli(['reset-password', '--email', EMAIL, '--hash', HASH], h.deps),
    ).resolves.toBe(0);

    expect(h.service.resetPassword).toHaveBeenCalledWith({ email: EMAIL, passwordHash: HASH });
    expect(h.out).toEqual([JSON.stringify({ event: 'synthetic_account_password_reset' })]);
  });

  it.each(['EMAIL_TAKEN', 'NOT_SYNTHETIC_ACCOUNT', 'ACCOUNT_NOT_FOUND'] as const)(
    'reports the command refusal %s with exit 2 and closes the database',
    async (reason) => {
      const h = harness();
      h.service.create.mockRejectedValue(new SyntheticAccountCommandError(reason));
      h.service.resetPassword.mockRejectedValue(new SyntheticAccountCommandError(reason));
      const argv =
        reason === 'EMAIL_TAKEN'
          ? ['create', '--slot', 'owner-check', '--email', EMAIL, '--hash', HASH]
          : ['reset-password', '--email', EMAIL, '--hash', HASH];

      await expect(runSyntheticAccountCli(argv, h.deps)).resolves.toBe(2);

      expect(h.err).toEqual([JSON.stringify({ event: 'synthetic_account_refused', reason })]);
      expect(h.out).toEqual([]);
      expect(h.close).toHaveBeenCalledOnce();
    },
  );

  it('reports a failure to open the runtime environment or database by stage and error name only', async () => {
    const h = harness();
    h.openService.mockRejectedValue(new Error(`Config validation error for ${EMAIL}`));

    await expect(
      runSyntheticAccountCli(['reset-password', '--email', EMAIL, '--hash', HASH], h.deps),
    ).resolves.toBe(1);

    expect(h.err).toEqual([
      JSON.stringify({ event: 'synthetic_account_failed', stage: 'open', errorName: 'Error' }),
    ]);
    expect(h.out).toEqual([]);
    expect(h.service.resetPassword).not.toHaveBeenCalled();
    expect(h.close).not.toHaveBeenCalled();
  });

  it('reports an unexpected failure by error name only', async () => {
    const h = harness();
    h.service.create.mockRejectedValue(new TypeError(`connect failed for ${EMAIL}`));

    await expect(
      runSyntheticAccountCli(
        ['create', '--slot', 'cron', '--email', EMAIL, '--hash', HASH],
        h.deps,
      ),
    ).resolves.toBe(1);

    expect(h.err).toEqual([
      JSON.stringify({ event: 'synthetic_account_failed', errorName: 'TypeError' }),
    ]);
    expect(h.close).toHaveBeenCalledOnce();
  });
});
