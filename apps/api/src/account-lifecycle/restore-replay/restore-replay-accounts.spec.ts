import { describe, expect, it } from 'vitest';
import {
  parseRestoreReplayAccounts,
  parseRestoreReplayArguments,
  RestoreReplayAccountsError,
  RestoreReplayUsageError,
} from './restore-replay-accounts.js';

const FIRST = '0b6f5f0e-6a43-4f3e-9d2a-1c4d8e7f6a51';
const SECOND = '7c1e2d3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';

describe('parseRestoreReplayAccounts', () => {
  it('reads one account id and withdrawal time per line, skips blank lines and keeps the first of a repeated id', () => {
    expect(
      parseRestoreReplayAccounts(
        `${FIRST},2026-12-13T01:02:03.004Z\r\n\n${SECOND},2026-12-13T05:06:07.008Z\n${FIRST},2026-12-13T09:00:00.000Z\n`,
      ),
    ).toEqual([
      { userId: FIRST, deletedAt: new Date('2026-12-13T01:02:03.004Z') },
      { userId: SECOND, deletedAt: new Date('2026-12-13T05:06:07.008Z') },
    ]);
    expect(parseRestoreReplayAccounts('\n')).toEqual([]);
  });

  it.each([
    ['an id that is not a UUID', 'user-1,2026-12-13T01:02:03.004Z'],
    ['an upper-case UUID', `${FIRST.toUpperCase()},2026-12-13T01:02:03.004Z`],
    ['a missing time', FIRST],
    ['a time without milliseconds', `${FIRST},2026-12-13T01:02:03Z`],
    ['a time with an offset', `${FIRST},2026-12-13T10:02:03.004+09:00`],
    ['a time that does not exist', `${FIRST},2026-02-30T01:02:03.004Z`],
    ['an extra column', `${FIRST},2026-12-13T01:02:03.004Z,x`],
  ])('rejects %s with the line number and without the line content', (_case, line) => {
    const content = `${SECOND},2026-12-13T05:06:07.008Z\n${line}\n`;

    let thrown: unknown;
    try {
      parseRestoreReplayAccounts(content);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(RestoreReplayAccountsError);
    expect((thrown as RestoreReplayAccountsError).lineNumber).toBe(2);
    expect((thrown as Error).message).not.toContain(SECOND);
    expect((thrown as Error).message).not.toContain(FIRST);
  });
});

describe('parseRestoreReplayArguments', () => {
  it('takes an account file or an explicit run without one', () => {
    expect(parseRestoreReplayArguments(['--accounts', '/run/restore-replay/accounts.csv'])).toEqual(
      { accountsPath: '/run/restore-replay/accounts.csv', sweepOnly: false },
    );
    expect(parseRestoreReplayArguments(['--no-accounts'])).toEqual({
      accountsPath: null,
      sweepOnly: true,
    });
  });

  it.each([[[]], [['--accounts']], [['--accounts', '--no-accounts']], [['--no-accounts', 'x']]])(
    'rejects %j',
    (argv) => {
      expect(() => parseRestoreReplayArguments(argv)).toThrow(RestoreReplayUsageError);
    },
  );
});
