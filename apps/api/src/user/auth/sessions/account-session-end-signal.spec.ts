import {
  ACCOUNT_SESSION_END_CHANNEL,
  ACCOUNT_SESSION_END_MAX_USER_IDS,
  accountSessionEndSignalPayloadSchema,
} from '@repo/account-contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  realtimeListenChannelName,
  RealtimeListenChannelNames,
} from '#platform/realtime/listen/realtime-listen-channel-names.js';
import { AccountSessionEndSignal } from './account-session-end-signal.js';

const SCHEMA = 'signal_sandbox';

describe('AccountSessionEndSignal', () => {
  const tx = { $queryRawTyped: vi.fn() };
  const signal = new AccountSessionEndSignal(
    new RealtimeListenChannelNames({ runtimeSchema: SCHEMA } as never),
  );

  beforeEach(() => {
    vi.clearAllMocks();
    tx.$queryRawTyped.mockResolvedValue([{ notified: 1 }]);
  });

  function sent() {
    return tx.$queryRawTyped.mock.calls.map(([query]) => {
      const [channel, payload] = (query as { values: unknown[] }).values as [string, string];
      return {
        channel,
        userIds: accountSessionEndSignalPayloadSchema.parse(JSON.parse(payload)).userIds,
      };
    });
  }

  it('sends nothing without a member', async () => {
    await signal.send(tx as never, []);

    expect(tx.$queryRawTyped).not.toHaveBeenCalled();
  });

  it('names each member once, on the channel the LISTEN connection of the same schema subscribes', async () => {
    await signal.send(tx as never, ['user-1', 'user-2', 'user-1']);

    expect(sent()).toEqual([
      {
        channel: realtimeListenChannelName(ACCOUNT_SESSION_END_CHANNEL, SCHEMA),
        userIds: ['user-1', 'user-2'],
      },
    ]);
  });

  it('splits more members than one payload takes and names every one of them once', async () => {
    const members = Array.from(
      { length: 2 * ACCOUNT_SESSION_END_MAX_USER_IDS + 1 },
      (_, index) => `user-${index}`,
    );

    await signal.send(tx as never, members);

    expect(sent().map(({ userIds }) => userIds.length)).toEqual([
      ACCOUNT_SESSION_END_MAX_USER_IDS,
      ACCOUNT_SESSION_END_MAX_USER_IDS,
      1,
    ]);
    expect(sent().flatMap(({ userIds }) => userIds)).toEqual(members);
  });

  it('fails the write of the caller when the signal cannot be sent', async () => {
    tx.$queryRawTyped.mockRejectedValue(new Error('notify failed'));

    await expect(signal.send(tx as never, ['user-1'])).rejects.toThrow('notify failed');
  });
});
