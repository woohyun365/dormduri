import {
  ACCOUNT_SESSION_END_MAX_USER_IDS,
  accountSessionEndSignalPayloadSchema,
} from '@repo/account-contract';
import { describe, expect, it, vi } from 'vitest';
import { accountSessionEndChannel, accountSessionEndSignal } from './session-end-signal.js';

function sentThrough(channel: string, userIds: readonly string[]) {
  const queries: { values: unknown[] }[] = [];
  const tx = {
    $queryRawTyped: vi.fn((query: { values: unknown[] }) => {
      queries.push(query);
      return Promise.resolve([]);
    }),
  };
  return accountSessionEndSignal(channel)
    .send(tx as never, userIds)
    .then(() =>
      queries.map(({ values: [name, payload] }) => ({
        name,
        userIds: accountSessionEndSignalPayloadSchema.parse(JSON.parse(String(payload))).userIds,
      })),
    );
}

describe('accountSessionEndSignal', () => {
  it('names each member once on its channel', async () => {
    await expect(sentThrough('account_session_end', ['a', 'b', 'a'])).resolves.toEqual([
      { name: 'account_session_end', userIds: ['a', 'b'] },
    ]);
  });

  it('splits more members than one message may name', async () => {
    const userIds = Array.from(
      { length: ACCOUNT_SESSION_END_MAX_USER_IDS + 1 },
      (_, index) => `user-${index}`,
    );

    const sent = await sentThrough('account_session_end', userIds);

    expect(sent.map((message) => message.userIds.length)).toEqual([
      ACCOUNT_SESSION_END_MAX_USER_IDS,
      1,
    ]);
    expect(sent.flatMap((message) => message.userIds)).toEqual(userIds);
  });

  it('adds a digest of a schema other than public to the channel', () => {
    expect(accountSessionEndChannel('public')).toBe('account_session_end');
    expect(accountSessionEndChannel(null)).toBe('account_session_end');
    expect(accountSessionEndChannel('it_suite')).toMatch(/^account_session_end@[0-9a-f]{12}$/u);
    expect(accountSessionEndChannel('it_other')).not.toBe(accountSessionEndChannel('it_suite'));
  });
});
