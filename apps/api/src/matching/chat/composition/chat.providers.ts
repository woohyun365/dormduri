import type { Provider } from '@nestjs/common';
import chatRealtimeConfig from '../realtime/chat-realtime.config.js';
import { registerRealtimeNamespace } from '#platform/realtime/namespaces/register-realtime-namespace.js';
import { REALTIME_DISPATCHER_CONFIG_PORT } from '#platform/realtime/realtime.tokens.js';
import { ChatService } from '../application/chat.service.js';
import { CHAT_BLOCK_SIDE_EFFECT_PORT } from '../application/ports/chat-block-side-effect.port.js';
import { CHAT_LIFECYCLE_SWEEP_PORT } from '../application/ports/chat-lifecycle-sweep.port.js';
import { CHAT_MATCH_THREAD_LIFECYCLE_PORT } from '../application/ports/chat-match-thread-lifecycle.port.js';
import { CHAT_REPORT_TARGET_CONTEXT_PORT } from '../application/ports/chat-report-target-context.port.js';
import { CHAT_THREAD_SEARCH_METADATA_READER_PORT } from '../application/ports/chat-thread-search-metadata-reader.port.js';
import { ChatThreadContextGuard } from '../context/chat-thread-context.guard.js';
import { ChatThreadContextResolver } from '../context/chat-thread-context.resolver.js';
import { ChatReportTargetContextResolver } from '../reports/chat-report-target-context.resolver.js';
import { ChatBlockSideEffectService } from '../lifecycle/chat-block-side-effect.service.js';
import { ConversationThreadLifecycleEventRepository } from '../lifecycle-events/conversation-thread-lifecycle-event.repository.js';
import { ConversationThreadLifecycleEventWriter } from '../lifecycle-events/conversation-thread-lifecycle-event.writer.js';
import { ChatMatchThreadLifecycleService } from '../lifecycle/chat-match-thread-lifecycle.service.js';
import { ChatSeasonLifecycleService } from '../lifecycle/chat-season-lifecycle.service.js';
import { ChatSubscriptionQueryService } from '../queries/chat-subscription-query.service.js';
import { ChatThreadSearchMetadataQuery } from '../queries/chat-thread-search-metadata.query.js';
import { ChatRealtimeAuthService } from '../realtime/chat-realtime-auth.service.js';
import { ChatRealtimeDispatcherService } from '../realtime/chat-realtime-dispatcher.service.js';
import { ChatRealtimeGateway } from '../realtime/chat-realtime.gateway.js';
import { ChatRealtimeMetricsService } from '../realtime/chat-realtime.metrics.js';
import { ChatRealtimePublisher } from '../realtime/chat-realtime-publisher.js';
import { ChatRealtimeRateLimiterService } from '../realtime/chat-realtime-rate-limiter.service.js';
import { CHAT_REALTIME_NAMESPACE } from '../realtime/chat-realtime.constants.js';

export const CHAT_APPLICATION_PROVIDERS: Provider[] = [
  ChatService,
  ChatThreadContextGuard,
  ChatThreadContextResolver,
  ChatSubscriptionQueryService,
  ChatThreadSearchMetadataQuery,
  ChatReportTargetContextResolver,
  {
    provide: CHAT_REPORT_TARGET_CONTEXT_PORT,
    useExisting: ChatReportTargetContextResolver,
  },
  {
    provide: CHAT_THREAD_SEARCH_METADATA_READER_PORT,
    useExisting: ChatThreadSearchMetadataQuery,
  },
];

export const CHAT_LIFECYCLE_PROVIDERS: Provider[] = [
  ConversationThreadLifecycleEventRepository,
  ConversationThreadLifecycleEventWriter,
  ChatBlockSideEffectService,
  ChatMatchThreadLifecycleService,
  ChatSeasonLifecycleService,
  {
    provide: CHAT_BLOCK_SIDE_EFFECT_PORT,
    useExisting: ChatBlockSideEffectService,
  },
  {
    provide: CHAT_MATCH_THREAD_LIFECYCLE_PORT,
    useExisting: ChatMatchThreadLifecycleService,
  },
  {
    provide: CHAT_LIFECYCLE_SWEEP_PORT,
    useExisting: ChatSeasonLifecycleService,
  },
];

// The HTTP message send uses both (send rate limit and its rejection metric). The gateway shares them.
export const CHAT_MESSAGE_RATE_LIMIT_PROVIDERS: Provider[] = [
  ChatRealtimeMetricsService,
  ChatRealtimeRateLimiterService,
];

/**
 * The `/chat` namespace, its outbox dispatcher and what only they use. ChatModule does not register this list while chat
 * is closed: an unused dispatcher would poll the database every second. Opening chat adds it to CHAT_PROVIDERS with the
 * RealtimeModule and BackgroundJobsModule imports, and brings back the `chat_realtime_dispatcher` alert conditions.
 */
export const CHAT_REALTIME_PROVIDERS: Provider[] = [
  ChatRealtimeAuthService,
  ChatRealtimeDispatcherService,
  ...registerRealtimeNamespace({
    namespace: CHAT_REALTIME_NAMESPACE,
    gateway: ChatRealtimeGateway,
  }),
  ChatRealtimePublisher,
  {
    provide: REALTIME_DISPATCHER_CONFIG_PORT,
    useExisting: chatRealtimeConfig.KEY,
  },
];

export const CHAT_PROVIDERS: Provider[] = [
  ...CHAT_APPLICATION_PROVIDERS,
  ...CHAT_LIFECYCLE_PROVIDERS,
  ...CHAT_MESSAGE_RATE_LIMIT_PROVIDERS,
];
