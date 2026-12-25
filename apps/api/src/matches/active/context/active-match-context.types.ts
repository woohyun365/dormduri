import type { AuthenticatedRequest } from '../../../platform/security/access/auth-actor-context.types.js';
import type { ActiveMatchStatus } from '@repo/database/enums';

export interface ActiveMatchContext {
  activeMatchId: string;
  actorUserId: string;
  actorParticipantId: string;
  counterpartParticipantId: string;
  status: ActiveMatchStatus;
  endedAt: Date | null;
}

export interface ActiveMatchDomainContexts {
  activeMatch?: ActiveMatchContext;
}

export interface ActiveMatchContextRequest extends AuthenticatedRequest {
  params?: Record<string, unknown>;
  domainContexts?: ActiveMatchDomainContexts;
}

export function setActiveMatchContext(
  request: ActiveMatchContextRequest,
  activeMatch: ActiveMatchContext,
) {
  request.domainContexts ??= {};
  request.domainContexts.activeMatch = activeMatch;
}

export function getActiveMatchContext(request: ActiveMatchContextRequest) {
  return request.domainContexts?.activeMatch ?? null;
}
