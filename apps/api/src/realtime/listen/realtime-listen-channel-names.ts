import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import databaseConfig from '../../platform/database/database.config.js';

// A PostgreSQL channel is an identifier: at most 63 bytes. The quoted LISTEN takes no double quote.
const CHANNEL_PATTERN = /^[A-Za-z0-9_.:#/@-]+$/u;
const CHANNEL_MAX_BYTES = 63;

export function realtimeListenChannelName(base: string, schema: string | null): string {
  if (!schema || schema === 'public') return base;
  return `${base}@${createHash('sha256').update(schema).digest('hex').slice(0, 12)}`;
}

export function assertRealtimeListenChannel(channel: string) {
  if (!CHANNEL_PATTERN.test(channel) || Buffer.byteLength(channel) > CHANNEL_MAX_BYTES) {
    throw new Error('[RealtimeListen] invalid channel name');
  }
}

/**
 * The channel name a sender passes to `pg_notify`, the same one the LISTEN connection of this runtime schema
 * subscribes. It reads only the database settings, so a one-off that sends but does not listen can provide it.
 */
@Injectable()
export class RealtimeListenChannelNames {
  constructor(
    @Inject(databaseConfig.KEY)
    private readonly settings: ConfigType<typeof databaseConfig>,
  ) {}

  channelName(base: string): string {
    const channel = realtimeListenChannelName(base, this.settings.runtimeSchema);
    assertRealtimeListenChannel(channel);
    return channel;
  }
}
