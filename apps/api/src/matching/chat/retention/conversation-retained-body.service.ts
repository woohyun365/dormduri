import type { Prisma } from '@repo/database/client';
import type { RetentionSealKey } from '@repo/retention-data-access';
import {
  ChatRealtimeOutboxService,
  hasChatRealtimeOutboxTx,
} from '../outbox/chat-realtime-outbox.service.js';
import {
  createStaticRetentionVaultSealKeyring,
  type RetentionVaultSealKeyring,
} from '#compliance/retention/config/retention-keys.js';
import {
  loadAddedIdentityHoldsTx,
  type AddedIdentityHold,
} from '#compliance/retention/retained-identities/retained-identity-hold.query.js';
import { ensureRetentionCaseTx } from '#compliance/retention/vault/retention-case.repository.js';
import { retainVaultPayloadTx } from '#compliance/retention/vault/retained-vault.service.js';

const CHAT_BODY_AAD_PREFIX = 'dormduri:chat-message-body:v1';
const chatRealtimeOutbox = new ChatRealtimeOutboxService();

export const conversationMessageTombstoneText = {
  ACCOUNT_DELETION_RETENTION: '보존 처리된 메시지입니다.',
  USER_MESSAGE_DELETED: '삭제된 메시지입니다.',
  MODERATION_POLICY_VIOLATION: '이 메시지는 운영 원칙에 위배되어 삭제되었습니다.',
  ADMIN_ACTION: '운영자에 의해 삭제된 메시지입니다.',
  RETENTION_DISPOSED: '보존 기간이 만료되어 삭제된 메시지입니다.',
} as const;

type ConversationMessageTombstoneReason = keyof typeof conversationMessageTombstoneText;
// The backoffice reads it with the retention library parser (parseRetainedChatMessageBodyPayload).
interface RetainedConversationBodyPlaintext {
  schemaVersion: 1;
  messageId: string;
  threadId: string;
  senderParticipantId: string | null;
  sentAt: string;
  body: string;
  bodyVersionAtRetention: number;
  retainedAt: string;
  tombstoneReason: ConversationMessageTombstoneReason;
  /** Part of schema version 1 payloads. The identity link review that set it is gone, so it stays null. */
  identityLinkReviewedAt: string | null;
}

type ThreadRecipientLookupTx = {
  conversationThread: {
    findUnique(args: unknown): Promise<{
      participantA: { userId: string };
      participantB: { userId: string };
      members: Array<{ participant: { userId: string } }>;
    } | null>;
  };
};

export interface ConversationRetainedBodyOwnerOptions {
  keyring?: RetentionVaultSealKeyring;
  /** null: no chat body key (the vault write fails). Unset: the public key of the runtime bundle. */
  bodySealKey?: RetentionSealKey | null;
}

export interface RetainAndTombstoneThreadMessagesInput {
  threadId: string;
  archiveJobId?: string | null;
  triggerUserId?: string | null;
  triggerRetainedIdentityId?: string | null;
  now: Date;
  reason?: Extract<ConversationMessageTombstoneReason, 'ACCOUNT_DELETION_RETENTION'>;
  metadata?: Record<string, unknown>;
}

export interface TombstoneConversationMessageInput {
  messageId: string;
  reason: ConversationMessageTombstoneReason;
  now: Date;
  retainOriginalBody: boolean;
  archiveJobId?: string | null;
  triggerUserId?: string | null;
  triggerRetainedIdentityId?: string | null;
  retentionCaseId?: string | null;
  /** The added holds of the trigger anchor, read once for a whole thread. */
  addedIdentityHolds?: readonly AddedIdentityHold[];
  metadata?: Record<string, unknown>;
}

export interface ConversationMessageTombstoneEventPayload {
  type: 'conversation.message.tombstoned';
  threadId: string;
  messageId: string;
  bodyState: 'TOMBSTONED';
  tombstoneReason: ConversationMessageTombstoneReason;
  body: string;
  occurredAt: string;
  bodyVersion: number;
}

export interface RetainAndTombstoneThreadMessagesResult {
  scannedCount: number;
  retainedCount: number;
  tombstonedCount: number;
  events: ConversationMessageTombstoneEventPayload[];
}

export function createConversationRetainedBodyOwner(
  options: ConversationRetainedBodyOwnerOptions = {},
) {
  return {
    retainAndTombstoneThreadMessagesTx(
      tx: Prisma.TransactionClient,
      input: RetainAndTombstoneThreadMessagesInput,
    ) {
      return retainAndTombstoneThreadMessagesTx(tx, input, options);
    },
    tombstoneConversationMessageTx(
      tx: Prisma.TransactionClient,
      input: TombstoneConversationMessageInput,
    ) {
      return tombstoneConversationMessageTx(tx, input, options);
    },
  };
}

export async function retainAndTombstoneThreadMessagesTx(
  tx: Prisma.TransactionClient,
  input: RetainAndTombstoneThreadMessagesInput,
  options: ConversationRetainedBodyOwnerOptions = {},
): Promise<RetainAndTombstoneThreadMessagesResult> {
  const messages = await tx.conversationMessage.findMany({
    where: {
      threadId: input.threadId,
      bodyState: { in: ['PLAIN', 'TOMBSTONED'] },
    },
    select: {
      id: true,
      threadId: true,
      body: true,
      bodyState: true,
      tombstoneReason: true,
      bodyVersion: true,
      retainedVaultObjectId: true,
      senderParticipantId: true,
      sentAt: true,
      senderParticipant: { select: { userId: true } },
    },
    orderBy: [{ sentAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });

  const result: RetainAndTombstoneThreadMessagesResult = {
    scannedCount: messages.length,
    retainedCount: 0,
    tombstonedCount: 0,
    events: [],
  };

  const reason = input.reason ?? 'ACCOUNT_DELETION_RETENTION';
  const retentionCase = await ensureRetentionCaseTx(tx, {
    reason: 'CHAT_THREAD_ARCHIVE',
    triggerUserId: input.triggerUserId,
    triggerRetainedIdentityId: input.triggerRetainedIdentityId,
    sourceTable: 'ConversationThread',
    sourceId: input.threadId,
    metadata: input.metadata ?? null,
  });
  const plainMessages = messages.filter((message) => message.bodyState === 'PLAIN');
  const addedIdentityHolds =
    input.triggerRetainedIdentityId && plainMessages.length > 0
      ? await loadAddedIdentityHoldsTx(tx, input.triggerRetainedIdentityId)
      : [];

  for (const message of plainMessages) {
    const event = await tombstoneConversationMessageTx(
      tx,
      {
        messageId: message.id,
        reason,
        now: input.now,
        retainOriginalBody: true,
        archiveJobId: input.archiveJobId,
        triggerUserId: input.triggerUserId,
        triggerRetainedIdentityId: input.triggerRetainedIdentityId,
        retentionCaseId: retentionCase.id,
        addedIdentityHolds,
        metadata: input.metadata,
      },
      options,
    );
    result.retainedCount += 1;
    result.tombstonedCount += 1;
    result.events.push(event);
  }

  return result;
}

export async function tombstoneConversationMessageTx(
  tx: Prisma.TransactionClient,
  input: TombstoneConversationMessageInput,
  options: ConversationRetainedBodyOwnerOptions = {},
): Promise<ConversationMessageTombstoneEventPayload> {
  const message = await tx.conversationMessage.findUnique({
    where: { id: input.messageId },
    select: {
      id: true,
      threadId: true,
      body: true,
      bodyState: true,
      tombstoneReason: true,
      bodyVersion: true,
      retainedVaultObjectId: true,
      senderParticipantId: true,
      sentAt: true,
      senderParticipant: { select: { userId: true } },
    },
  });

  if (!message) {
    throw new Error('[conversation-retained-body-owner] message not found');
  }

  if (message.bodyState === 'DISPOSED') {
    throw new Error('[conversation-retained-body-owner] disposed message cannot be tombstoned');
  }

  if (message.bodyState === 'TOMBSTONED') {
    return {
      type: 'conversation.message.tombstoned',
      threadId: message.threadId,
      messageId: message.id,
      bodyState: 'TOMBSTONED',
      tombstoneReason: message.tombstoneReason ?? input.reason,
      body: message.body,
      occurredAt: input.now.toISOString(),
      bodyVersion: message.bodyVersion,
    };
  }

  let retainedVaultObjectId = message.retainedVaultObjectId;
  if (input.retainOriginalBody && message.bodyState === 'PLAIN' && !retainedVaultObjectId) {
    const retentionCaseId =
      input.retentionCaseId ??
      (
        await ensureRetentionCaseTx(tx, {
          reason: 'CHAT_THREAD_ARCHIVE',
          triggerUserId: input.triggerUserId,
          triggerRetainedIdentityId: input.triggerRetainedIdentityId,
          sourceTable: 'ConversationThread',
          sourceId: message.threadId,
          metadata: input.metadata ?? null,
        })
      ).id;

    const retained = await retainVaultPayloadTx(
      tx,
      {
        target: 'CHAT_MESSAGE_BODY',
        sourceTable: 'ConversationMessage',
        sourceId: message.id,
        archiveJobId: input.archiveJobId,
        subjectUserId: message.senderParticipant.userId,
        subjectRetainedIdentityId:
          input.triggerUserId && input.triggerUserId === message.senderParticipant.userId
            ? input.triggerRetainedIdentityId
            : null,
        subjectParticipantId: message.senderParticipantId,
        subjectRole: 'MESSAGE_SENDER',
        keyPurpose: 'CHAT_BODY',
        payloadSchemaVersion: 1,
        plaintext: {
          schemaVersion: 1,
          messageId: message.id,
          threadId: message.threadId,
          senderParticipantId: message.senderParticipantId,
          sentAt: message.sentAt.toISOString(),
          body: message.body,
          bodyVersionAtRetention: message.bodyVersion,
          retainedAt: input.now.toISOString(),
          tombstoneReason: input.reason,
          identityLinkReviewedAt: null,
        } satisfies RetainedConversationBodyPlaintext,
        aad: buildChatBodyAad(message.id),
        retainedAt: input.now,
        metadata: input.metadata,
        retentionCaseId,
        holdReason: 'CHAT_THREAD_ARCHIVE',
        holdUntil: null,
        addedIdentityHolds: input.addedIdentityHolds,
      },
      { keyring: resolveConversationKeyring(options) },
    );
    retainedVaultObjectId = retained.id;
  }

  const tombstoneBody = conversationMessageTombstoneText[input.reason];
  const updated = await tx.conversationMessage.update({
    where: { id: message.id },
    data: {
      body: tombstoneBody,
      bodyState: 'TOMBSTONED',
      tombstoneReason: input.reason,
      tombstonedAt: input.now,
      bodyRetainedAt: input.retainOriginalBody ? input.now : undefined,
      retainedVaultObjectId: retainedVaultObjectId ?? undefined,
      bodyVersion: { increment: 1 },
    },
    select: {
      id: true,
      threadId: true,
      body: true,
      bodyVersion: true,
    },
  });

  const event = {
    type: 'conversation.message.tombstoned',
    threadId: updated.threadId,
    messageId: updated.id,
    bodyState: 'TOMBSTONED',
    tombstoneReason: input.reason,
    body: updated.body,
    occurredAt: input.now.toISOString(),
    bodyVersion: updated.bodyVersion,
  } satisfies ConversationMessageTombstoneEventPayload;

  await appendTombstoneOutboxIfSupported(tx, event);

  return event;
}

async function appendTombstoneOutboxIfSupported(
  tx: Prisma.TransactionClient,
  event: ConversationMessageTombstoneEventPayload,
) {
  if (!hasChatRealtimeOutboxTx(tx) || !hasThreadRecipientLookupTx(tx)) {
    return;
  }

  await chatRealtimeOutbox.deleteMessageCreatedEventsForMessage(tx, {
    messageId: event.messageId,
  });

  const thread = await tx.conversationThread.findUnique({
    where: { id: event.threadId },
    select: {
      participantA: {
        select: { userId: true },
      },
      participantB: {
        select: { userId: true },
      },
      members: {
        select: {
          participant: {
            select: { userId: true },
          },
        },
      },
    },
  });
  const recipientUserIds = [
    ...(thread?.members.map((member) => member.participant.userId) ?? []),
    ...(thread ? [thread.participantA.userId, thread.participantB.userId] : []),
  ];

  await chatRealtimeOutbox.appendMessageTombstoned(tx, {
    threadId: event.threadId,
    messageId: event.messageId,
    body: event.body,
    bodyState: event.bodyState,
    tombstoneReason: event.tombstoneReason,
    bodyVersion: event.bodyVersion,
    recipientUserIds,
    occurredAt: new Date(event.occurredAt),
  });
}

function hasThreadRecipientLookupTx(candidate: unknown): candidate is ThreadRecipientLookupTx {
  if (!candidate || typeof candidate !== 'object') {
    return false;
  }

  return (
    typeof (candidate as Partial<ThreadRecipientLookupTx>).conversationThread?.findUnique ===
    'function'
  );
}

function resolveConversationKeyring(options: ConversationRetainedBodyOwnerOptions) {
  if (options.keyring) {
    return options.keyring;
  }
  if (options.bodySealKey !== undefined) {
    return createStaticRetentionVaultSealKeyring({ CHAT_BODY: options.bodySealKey });
  }
  return undefined;
}

function buildChatBodyAad(messageId: string) {
  return `${CHAT_BODY_AAD_PREFIX}:${messageId}`;
}
