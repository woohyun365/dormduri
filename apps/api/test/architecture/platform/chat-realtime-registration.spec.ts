import 'reflect-metadata';
import type { DynamicModule, Provider, Type } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { CHAT_REALTIME_PROVIDERS } from '../../../src/chat/composition/chat.providers.js';
import { ChatRealtimeDispatcherService } from '../../../src/chat/realtime/chat-realtime-dispatcher.service.js';
import { ChatRealtimeRateLimiterService } from '../../../src/chat/realtime/chat-realtime-rate-limiter.service.js';
import { ChatRealtimeGateway } from '../../../src/chat/realtime/chat-realtime.gateway.js';
import { NotificationOutboxDispatcherService } from '../../../src/notifications/outbox/notification-dispatcher.service.js';
import { NotificationRealtimeGateway } from '../../../src/notifications/realtime/notification-realtime.gateway.js';

type ModuleEntry = Type | DynamicModule | Promise<DynamicModule>;

const tokenOf = (provider: Provider): unknown =>
  typeof provider === 'function' ? provider : provider.provide;

/** Every provider token the module graph under `root` registers, read from the module metadata. */
async function registeredTokens(root: ModuleEntry): Promise<Set<unknown>> {
  const tokens = new Set<unknown>();
  const seen = new Set<unknown>();
  const queue: ModuleEntry[] = [root];
  for (let next = queue.shift(); next; next = queue.shift()) {
    const entry = await next;
    if (seen.has(entry)) continue;
    seen.add(entry);
    const dynamic = 'module' in entry ? entry : undefined;
    const target = dynamic?.module ?? entry;
    const read = <T>(key: string) => (Reflect.getMetadata(key, target) as T[] | undefined) ?? [];
    const providers = [...read<Provider>(MODULE_METADATA.PROVIDERS), ...(dynamic?.providers ?? [])];
    for (const provider of providers) tokens.add(tokenOf(provider));
    queue.push(
      ...read<ModuleEntry>(MODULE_METADATA.IMPORTS),
      ...((dynamic?.imports ?? []) as ModuleEntry[]),
    );
  }
  return tokens;
}

describe('chat realtime registration while chat is closed', () => {
  it('registers no chat namespace, dispatcher or anything only they use', async () => {
    const tokens = await registeredTokens(AppModule);
    const delivery = CHAT_REALTIME_PROVIDERS.map(tokenOf);

    // The list still holds the namespace and the dispatcher that opening chat registers.
    expect(delivery).toEqual(
      expect.arrayContaining([ChatRealtimeGateway, ChatRealtimeDispatcherService]),
    );
    expect(delivery.filter((token) => tokens.has(token))).toEqual([]);
  });

  it('keeps the notification delivery and the send rate limit of the chat HTTP API registered', async () => {
    const tokens = await registeredTokens(AppModule);

    expect(tokens).toContain(NotificationRealtimeGateway);
    expect(tokens).toContain(NotificationOutboxDispatcherService);
    expect(tokens).toContain(ChatRealtimeRateLimiterService);
  });
});
