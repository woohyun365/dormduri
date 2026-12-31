import type { ChatLifecycleSweepResult } from '#matching/chat/application/ports/chat-lifecycle-sweep.port.js';
import type { LegalRevisionNoticeSweepResult } from '#compliance/legal/commands/legal-revision-notice.command.js';
import type { MatchHistoryMaterializationResult } from '#matching/matches/application/ports/match-history-materialization.port.js';
import type { BookmarkExpirationSweepResult } from '#matching/bookmarks/application/bookmark-lifecycle.service.js';
import type { SeasonParticipantBackfillResult } from '#matching/season-participants/participants/season-participant-records.js';
import type { CloseIdleSupportTicketsResult } from '#engagement/support/commands/close-idle-support-tickets.command.js';
import type { CloseProductMetricPeriodsResult } from '#engagement/product-metrics/closing/close-product-metric-periods.command.js';
import type { SweepRunResult } from './sweep-task-runner.js';

interface MatchLifecycleTransitionSweepResult {
  expiredRequests: number;
  expiredUnmatchRequests: number;
  seasonEndedActiveMatches: number;
}

/** State transitions of the lifecycle sweep (every 5 minutes and at season boundaries). */
export interface LifecycleSweepTaskResults {
  matchTransitions: MatchLifecycleTransitionSweepResult;
  threadTransitions: ChatLifecycleSweepResult;
  matchHistory: MatchHistoryMaterializationResult;
  participantBackfill: SeasonParticipantBackfillResult[];
  socialSafetyBookmarkCleanupSweep: BookmarkExpirationSweepResult;
  supportTicketAutoClose: CloseIdleSupportTicketsResult;
  legalRevisionNoticeSweep: LegalRevisionNoticeSweepResult;
  productMetricPeriods: CloseProductMetricPeriodsResult;
}

export type LifecycleSweepTaskName = keyof LifecycleSweepTaskResults;
export type LifecycleSweepResult = SweepRunResult<LifecycleSweepTaskResults>;
