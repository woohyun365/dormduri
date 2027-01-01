import { parseArgs } from 'node:util';
import {
  SyntheticAccountCommandError,
  type CreateSyntheticAccountInput,
  type ResetSyntheticAccountPasswordInput,
  type SyntheticAccountKind,
} from './synthetic-account.commands.js';
import { errorType } from '#platform/observability/logging/error-type.js';

/**
 * Synthetic account CLI (auth e2e verification D-AEV5, Owner V-PR2-Q1). Three subcommands:
 *   hash            Owner's computer. Reads the password twice from the terminal without echo and prints only its
 *                   argon2id hash with the current Auth parameters. The password never reaches a command line or a log.
 *   create          User host one-off (SSM document dormduri-api-synthetic-account). Creates one of the four
 *                   synthetic accounts from a slot, its simulator address and the hash.
 *   reset-password  Same one-off. Sets a new hash on a synthetic account (VP-28 recovery by rotation).
 * The address label is the Owner's random secret (20 to 32 characters) so a public address form cannot lock the
 * account; the output never holds the address or the hash. Exit codes: 0 done, 1 failure, 2 refused by the command,
 * 64 input refused.
 */
export const SYNTHETIC_ACCOUNT_SLOTS = {
  'web-smoke': { kind: 'SYNTHETIC_UNATTENDED', nicknameDigit: 1 },
  'api-smoke': { kind: 'SYNTHETIC_UNATTENDED', nicknameDigit: 2 },
  cron: { kind: 'SYNTHETIC_UNATTENDED', nicknameDigit: 3 },
  'owner-check': { kind: 'SYNTHETIC_OWNER_CHECK', nicknameDigit: 4 },
} as const satisfies Record<string, { kind: SyntheticAccountKind; nicknameDigit: number }>;

export type SyntheticAccountSlot = keyof typeof SYNTHETIC_ACCOUNT_SLOTS;

// Fixed academic identity: a synthetic account is not a student, and the values only need to pass the profile rules.
const SYNTHETIC_ACADEMIC_IDENTITY = {
  gender: 'M',
  campus: 'CHUNCHEON',
  collegeCode: 'CHUNCHEON_IT',
  birthYear: 2000,
} as const;

export const SYNTHETIC_ACCOUNT_PASSWORD_MIN_LENGTH = 20;
export const SYNTHETIC_ACCOUNT_EMAIL_INPUT =
  /^success\+[a-z0-9-]{20,32}@simulator\.amazonses\.com$/;

const isSlot = (value: unknown): value is SyntheticAccountSlot =>
  typeof value === 'string' && Object.hasOwn(SYNTHETIC_ACCOUNT_SLOTS, value);
const isEmail = (value: unknown): value is string =>
  typeof value === 'string' && SYNTHETIC_ACCOUNT_EMAIL_INPUT.test(value);
const isHash = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256;

export interface SyntheticAccountCliDeps {
  readHiddenLine(prompt: string): Promise<string>;
  hasher: {
    hashOperatorPassword(password: string): Promise<string | null>;
    isCurrentParameterHash(hash: string): boolean;
  };
  openService(): Promise<{
    service: {
      create(input: CreateSyntheticAccountInput): Promise<{ userId: string }>;
      resetPassword(input: ResetSyntheticAccountPasswordInput): Promise<{ userId: string }>;
    };
    close(): Promise<void>;
  }>;
  stdout(line: string): void;
  stderr(line: string): void;
}

const USAGE =
  'usage: synthetic-account hash | create --slot <web-smoke|api-smoke|cron|owner-check> --email <address> --hash <argon2id> | reset-password --email <address> --hash <argon2id>';

export async function runSyntheticAccountCli(
  argv: string[],
  deps: SyntheticAccountCliDeps,
): Promise<number> {
  const [subcommand, ...rest] = argv;
  if (subcommand === 'hash' && rest.length === 0) return hashCommand(deps);
  if (subcommand === 'create' || subcommand === 'reset-password') {
    let values: Record<string, string | boolean | undefined>;
    try {
      ({ values } = parseArgs({
        args: rest,
        options: { slot: { type: 'string' }, email: { type: 'string' }, hash: { type: 'string' } },
        strict: true,
      }));
    } catch {
      return refuseInput(deps);
    }
    const { slot, email, hash } = values;
    if (!isEmail(email) || !isHash(hash)) return refuseInput(deps);
    if (subcommand === 'create') {
      if (!isSlot(slot)) return refuseInput(deps);
      const account = SYNTHETIC_ACCOUNT_SLOTS[slot];
      return runCommand(deps, hash, 'synthetic_account_created', slot, (service) =>
        service.create({
          kind: account.kind,
          email,
          nickname: `운영자점검${account.nicknameDigit}`,
          ...SYNTHETIC_ACADEMIC_IDENTITY,
          passwordHash: hash,
        }),
      );
    }
    if (slot !== undefined) return refuseInput(deps);
    return runCommand(deps, hash, 'synthetic_account_password_reset', null, (service) =>
      service.resetPassword({ email, passwordHash: hash }),
    );
  }
  return refuseInput(deps);
}

async function hashCommand(deps: SyntheticAccountCliDeps): Promise<number> {
  const password = await deps.readHiddenLine('password: ');
  const again = await deps.readHiddenLine('password again: ');
  if (password !== again) {
    deps.stderr(JSON.stringify({ event: 'synthetic_account_hash_refused', reason: 'MISMATCH' }));
    return 64;
  }
  if (password.length < SYNTHETIC_ACCOUNT_PASSWORD_MIN_LENGTH) {
    deps.stderr(JSON.stringify({ event: 'synthetic_account_hash_refused', reason: 'LENGTH' }));
    return 64;
  }
  // The deploy smoke changes the password and sends this one back as a new password, so it must pass the Auth
  // new-password rules, not only login.
  const hash = await deps.hasher.hashOperatorPassword(password);
  if (hash === null) {
    deps.stderr(
      JSON.stringify({ event: 'synthetic_account_hash_refused', reason: 'PASSWORD_POLICY' }),
    );
    return 64;
  }
  deps.stdout(hash);
  return 0;
}

async function runCommand(
  deps: SyntheticAccountCliDeps,
  hash: string,
  event: string,
  slot: SyntheticAccountSlot | null,
  call: (
    service: Awaited<ReturnType<SyntheticAccountCliDeps['openService']>>['service'],
  ) => Promise<{ userId: string }>,
): Promise<number> {
  if (!deps.hasher.isCurrentParameterHash(hash)) {
    deps.stderr(
      JSON.stringify({ event: 'synthetic_account_refused', reason: 'PASSWORD_HASH_PARAMETERS' }),
    );
    return 64;
  }
  let opened: Awaited<ReturnType<SyntheticAccountCliDeps['openService']>>;
  try {
    opened = await deps.openService();
  } catch (error) {
    // Runtime environment, configuration or database start failed before any command ran.
    deps.stderr(
      JSON.stringify({
        event: 'synthetic_account_failed',
        stage: 'open',
        errorName: errorType(error),
      }),
    );
    return 1;
  }
  try {
    await call(opened.service);
    deps.stdout(JSON.stringify(slot ? { event, slot } : { event }));
    return 0;
  } catch (error) {
    if (error instanceof SyntheticAccountCommandError) {
      deps.stderr(JSON.stringify({ event: 'synthetic_account_refused', reason: error.reason }));
      return 2;
    }
    deps.stderr(
      JSON.stringify({
        event: 'synthetic_account_failed',
        errorName: errorType(error),
      }),
    );
    return 1;
  } finally {
    await opened.close();
  }
}

function refuseInput(deps: SyntheticAccountCliDeps): number {
  deps.stderr(USAGE);
  return 64;
}
