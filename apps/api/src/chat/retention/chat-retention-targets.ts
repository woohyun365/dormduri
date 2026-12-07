import { Injectable } from '@nestjs/common';
import type { ArchiveDeletionJobHandlers } from '../../retention/archive-jobs/archive-job.types.js';
import { RetentionTargetHandlerRegistry } from '../../retention/composition/retention-target-handler.registry.js';
import type { RetentionReviewJobHandlers } from '../../retention/review-jobs/retention-review-job.types.js';
import {
  createConversationRetainedBodyOwner,
  type ConversationRetainedBodyOwnerOptions,
} from './conversation-retained-body.service.js';
import { archiveThreadRetentionJob } from './thread-retention-archive.handler.js';

// Chat's retention targets: archived thread message bodies and the later identity link review.
export function createChatRetentionTargetHandlers(
  options: ConversationRetainedBodyOwnerOptions = {},
): { archive: ArchiveDeletionJobHandlers; review: RetentionReviewJobHandlers } {
  const conversationRetention = createConversationRetainedBodyOwner(options);

  return {
    archive: {
      THREAD_RETENTION: ({ prisma, job, now }) =>
        archiveThreadRetentionJob(prisma, job, now, conversationRetention),
    },
    review: {
      CHAT_IDENTITY_LINK: async ({ prisma, job, now }) => {
        const review = await prisma.runSerializableTransaction((tx) =>
          conversationRetention.reviewRetainedConversationIdentityLinksTx(tx, {
            threadId: job.sourceId,
            now,
            metadata: {
              retentionReviewJobId: job.id,
              retentionReviewJobTarget: job.target,
            },
          }),
        );
        return {
          ok: true,
          reviewedCount: review.scannedCount,
          minimizedCount: review.minimizedCount,
          rescheduleAt: review.nextReviewAt,
        };
      },
    },
  };
}

@Injectable()
export class ChatRetentionTargetRegistration {
  constructor(registry: RetentionTargetHandlerRegistry) {
    const handlers = createChatRetentionTargetHandlers();
    registry.registerArchiveHandler('THREAD_RETENTION', handlers.archive.THREAD_RETENTION!);
    registry.registerReviewHandler('CHAT_IDENTITY_LINK', handlers.review.CHAT_IDENTITY_LINK!);
  }
}
