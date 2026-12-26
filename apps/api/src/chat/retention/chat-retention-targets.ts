import { Injectable } from '@nestjs/common';
import type { ArchiveDeletionJobHandlers } from '#compliance/retention/archive-jobs/archive-job.types.js';
import { RetentionTargetHandlerRegistry } from '#compliance/retention/composition/retention-target-handler.registry.js';
import {
  createConversationRetainedBodyOwner,
  type ConversationRetainedBodyOwnerOptions,
} from './conversation-retained-body.service.js';
import { archiveThreadRetentionJob } from './thread-retention-archive.handler.js';

// Chat's retention target: archived thread message bodies.
export function createChatRetentionTargetHandlers(
  options: ConversationRetainedBodyOwnerOptions = {},
): { archive: ArchiveDeletionJobHandlers } {
  const conversationRetention = createConversationRetainedBodyOwner(options);

  return {
    archive: {
      THREAD_RETENTION: ({ prisma, job, now }) =>
        archiveThreadRetentionJob(prisma, job, now, conversationRetention),
    },
  };
}

@Injectable()
export class ChatRetentionTargetRegistration {
  constructor(registry: RetentionTargetHandlerRegistry) {
    const handlers = createChatRetentionTargetHandlers();
    registry.registerArchiveHandler('THREAD_RETENTION', handlers.archive.THREAD_RETENTION!);
  }
}
