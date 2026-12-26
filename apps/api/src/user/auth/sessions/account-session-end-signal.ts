import { Injectable } from '@nestjs/common';
import {
  ACCOUNT_SESSION_END_CHANNEL,
  ACCOUNT_SESSION_END_MAX_USER_IDS,
  type AccountSessionEndSignalPayload,
} from '@repo/account-contract';
import type { Prisma } from '@repo/database/client';
import { notifyChannel } from '@repo/database/sql';
import { RealtimeListenChannelNames } from '#platform/realtime/listen/realtime-listen-channel-names.js';

/** The transaction that ends the sessions; the signal goes out only when it commits. */
export type AccountSessionEndSignalClient = Pick<Prisma.TransactionClient, '$queryRawTyped'>;

/**
 * Tells every API instance that sessions of these members may have ended, so it judges their open realtime
 * connections (AU-R163). A write that revokes or expires sessions, restricts or deletes an account or marks a session
 * as owing reconsent sends it with its own transaction client: a rollback sends nothing, and a failed send fails the
 * write. The payload names members only.
 */
@Injectable()
export class AccountSessionEndSignal {
  constructor(private readonly channels: RealtimeListenChannelNames) {}

  async send(tx: AccountSessionEndSignalClient, userIds: readonly string[]): Promise<void> {
    const unique = [...new Set(userIds)];
    const channel = this.channels.channelName(ACCOUNT_SESSION_END_CHANNEL);
    for (let start = 0; start < unique.length; start += ACCOUNT_SESSION_END_MAX_USER_IDS) {
      const payload: AccountSessionEndSignalPayload = {
        userIds: unique.slice(start, start + ACCOUNT_SESSION_END_MAX_USER_IDS),
      };
      await tx.$queryRawTyped(notifyChannel(channel, JSON.stringify(payload)));
    }
  }
}
