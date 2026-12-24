import type { AuthenticatedRequest } from '../../platform/security/access/auth-actor-context.types.js';
import type { ConversationThreadMemberState, ConversationThreadStatus } from '@repo/database/enums';

export interface ChatThreadContext {
  threadId: string;
  actorUserId: string;
  actorParticipantId: string;
  memberState: ConversationThreadMemberState;
  threadStatus: ConversationThreadStatus;
  closedAt: Date | null;
  closedReason: string | null;
  lastVisibleAt: Date | null;
}

export interface ChatThreadDomainContexts {
  chatThread?: ChatThreadContext;
}

export interface ChatThreadContextRequest extends AuthenticatedRequest {
  params?: Record<string, unknown>;
  domainContexts?: ChatThreadDomainContexts;
}

export function setChatThreadContext(
  request: ChatThreadContextRequest,
  chatThread: ChatThreadContext,
) {
  request.domainContexts ??= {};
  request.domainContexts.chatThread = chatThread;
}

export function getChatThreadContext(request: ChatThreadContextRequest) {
  return request.domainContexts?.chatThread ?? null;
}
