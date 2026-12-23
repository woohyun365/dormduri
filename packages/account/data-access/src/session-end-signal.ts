import { createHash } from 'node:crypto';
import {
  ACCOUNT_SESSION_END_CHANNEL,
  ACCOUNT_SESSION_END_MAX_USER_IDS,
  type AccountSessionEndSignalPayload,
} from '@repo/account-contract';
import { notifyChannel } from '@repo/database/sql';
import type { SessionEndSignal } from './session-end.js';

/**
 * The channel the user API instances of a database schema listen on. Channels are shared by the whole database, so a
 * schema other than `public` adds a digest of its name. The user API names its LISTEN channels by the same rule and a
 * test there compares the two.
 */
export function accountSessionEndChannel(schema: string | null | undefined): string {
  if (!schema || schema === 'public') return ACCOUNT_SESSION_END_CHANNEL;
  const digest = createHash('sha256').update(schema).digest('hex').slice(0, 12);
  return `${ACCOUNT_SESSION_END_CHANNEL}@${digest}`;
}

/** The signal of AU-R163 on one channel. Its payload names members only, at most the contract's number a message. */
export function accountSessionEndSignal(channel: string): SessionEndSignal {
  return {
    async send(tx, userIds) {
      const unique = [...new Set(userIds)];
      for (let start = 0; start < unique.length; start += ACCOUNT_SESSION_END_MAX_USER_IDS) {
        const payload: AccountSessionEndSignalPayload = {
          userIds: unique.slice(start, start + ACCOUNT_SESSION_END_MAX_USER_IDS),
        };
        await tx.$queryRawTyped(notifyChannel(channel, JSON.stringify(payload)));
      }
    },
  };
}
