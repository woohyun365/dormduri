/**
 * The withdrawals to replay after a backup restore: one `<account id>,<withdrawal time>` line per account that
 * withdrew after the restore point, read from the database the incident replaced (data-retention.md DR-R14). The
 * time is the account's `deletedAt` in UTC ISO 8601 with milliseconds, as the runbook query writes it.
 */
export interface RestoreReplayAccount {
  userId: string;
  deletedAt: Date;
}

const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WITHDRAWAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// The message names a line number only: the file holds account ids, which the one-off never prints.
export class RestoreReplayAccountsError extends Error {
  constructor(readonly lineNumber: number) {
    super(`[RestoreReplay] line ${lineNumber} is not "<account id>,<withdrawal time>"`);
    this.name = 'RestoreReplayAccountsError';
  }
}

/** Blank lines are skipped and a repeated account keeps its first line. */
export function parseRestoreReplayAccounts(content: string): RestoreReplayAccount[] {
  const accounts = new Map<string, RestoreReplayAccount>();
  for (const [index, rawLine] of content.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (line === '') {
      continue;
    }
    const [userId, withdrawalTime, ...rest] = line.split(',');
    const deletedAt = new Date(withdrawalTime ?? '');
    if (
      rest.length > 0 ||
      userId === undefined ||
      !ACCOUNT_ID.test(userId) ||
      withdrawalTime === undefined ||
      !WITHDRAWAL_TIME.test(withdrawalTime) ||
      Number.isNaN(deletedAt.getTime()) ||
      deletedAt.toISOString() !== withdrawalTime
    ) {
      throw new RestoreReplayAccountsError(index + 1);
    }
    if (!accounts.has(userId)) {
      accounts.set(userId, { userId, deletedAt });
    }
  }
  return [...accounts.values()];
}

export type RestoreReplayArguments =
  { accountsPath: string; sweepOnly: false } | { accountsPath: null; sweepOnly: true };

export class RestoreReplayUsageError extends Error {
  constructor() {
    super('[RestoreReplay] usage: restore-replay.cli.js --accounts <file> | --no-accounts');
    this.name = 'RestoreReplayUsageError';
  }
}

/**
 * `--accounts <file>` replays the listed withdrawals; `--no-accounts` says the replaced database could not be read
 * and runs only the session, mail and retention steps. One of the two is required, so a forgotten list is not
 * taken for an empty one.
 */
export function parseRestoreReplayArguments(argv: readonly string[]): RestoreReplayArguments {
  if (argv.length === 1 && argv[0] === '--no-accounts') {
    return { accountsPath: null, sweepOnly: true };
  }
  if (argv.length === 2 && argv[0] === '--accounts' && argv[1] && !argv[1].startsWith('-')) {
    return { accountsPath: argv[1], sweepOnly: false };
  }
  throw new RestoreReplayUsageError();
}
