import { Inject, Injectable } from '@nestjs/common';
import {
  CHAT_LIFECYCLE_SWEEP_PORT,
  type ChatLifecycleSweepPort,
} from '#matching/chat/application/ports/chat-lifecycle-sweep.port.js';
import { AuthMailOutboxWriter } from '#user/auth/mail/auth-mail-outbox-writer.service.js';
import { LegalRevisionNoticeCommand } from '#compliance/legal/commands/legal-revision-notice.command.js';
import {
  MATCH_HISTORY_MATERIALIZATION_PORT,
  type MatchHistoryMaterializationPort,
} from '#matching/matches/application/ports/match-history-materialization.port.js';
import {
  MATCH_LIFECYCLE_SWEEP_PORT,
  type MatchLifecycleSweepPort,
} from '#matching/matches/application/ports/match-lifecycle-sweep.port.js';
import { SeasonParticipantsService } from '#matching/season-participants/application/season-participants.service.js';
import { BookmarkLifecycleService } from '#matching/bookmarks/application/bookmark-lifecycle.service.js';
import { CloseIdleSupportTicketsCommand } from '#engagement/support/commands/close-idle-support-tickets.command.js';
import { CloseProductMetricPeriodsCommand } from '#engagement/product-metrics/closing/close-product-metric-periods.command.js';
import type { LifecycleSweepTaskPort } from '../lifecycle-sweep-task.port.js';

@Injectable()
export class MatchLifecycleTransitionSweepTask implements LifecycleSweepTaskPort<'matchTransitions'> {
  readonly name = 'matchTransitions' as const;
  readonly order = 10;

  constructor(
    @Inject(MATCH_LIFECYCLE_SWEEP_PORT)
    private readonly matchLifecycleSweep: MatchLifecycleSweepPort,
  ) {}

  run(now: Date) {
    return this.matchLifecycleSweep.sweepMatchLifecycleTransitions(now);
  }
}

@Injectable()
export class ChatThreadLifecycleSweepTask implements LifecycleSweepTaskPort<'threadTransitions'> {
  readonly name = 'threadTransitions' as const;
  readonly order = 20;

  constructor(
    @Inject(CHAT_LIFECYCLE_SWEEP_PORT)
    private readonly chatLifecycleSweep: ChatLifecycleSweepPort,
  ) {}

  run(now: Date) {
    return this.chatLifecycleSweep.sweepThreadLifecycle(now);
  }
}

@Injectable()
export class MatchHistoryMaterializationSweepTask implements LifecycleSweepTaskPort<'matchHistory'> {
  readonly name = 'matchHistory' as const;
  readonly order = 30;

  constructor(
    @Inject(MATCH_HISTORY_MATERIALIZATION_PORT)
    private readonly matchHistoryMaterialization: MatchHistoryMaterializationPort,
  ) {}

  run(now: Date) {
    return this.matchHistoryMaterialization.materializeEndedSeasonHistory(now);
  }
}

@Injectable()
export class SeasonParticipantBackfillSweepTask implements LifecycleSweepTaskPort<'participantBackfill'> {
  readonly name = 'participantBackfill' as const;
  readonly order = 40;

  constructor(private readonly seasonParticipantsService: SeasonParticipantsService) {}

  run(now: Date) {
    return this.seasonParticipantsService.backfillCurrentSeasonParticipants(now);
  }
}

@Injectable()
export class SocialSafetyBookmarkCleanupSweepTask implements LifecycleSweepTaskPort<'socialSafetyBookmarkCleanupSweep'> {
  readonly name = 'socialSafetyBookmarkCleanupSweep' as const;
  readonly order = 45;

  constructor(private readonly bookmarkLifecycleService: BookmarkLifecycleService) {}

  run(now: Date) {
    return this.bookmarkLifecycleService.expireEndedSeasonBookmarks(now);
  }
}

@Injectable()
export class SupportTicketAutoCloseSweepTask implements LifecycleSweepTaskPort<'supportTicketAutoClose'> {
  readonly name = 'supportTicketAutoClose' as const;
  readonly order = 50;

  constructor(private readonly closeIdleTickets: CloseIdleSupportTicketsCommand) {}

  run(now: Date) {
    return this.closeIdleTickets.execute(now);
  }
}

// The revision notice of approved significant legal versions (legal-basis LB-R10): legal finds the due
// versions and owns each version's transaction, and the auth mail outbox queues the member mails in it.
@Injectable()
export class LegalRevisionNoticeSweepTask implements LifecycleSweepTaskPort<'legalRevisionNoticeSweep'> {
  readonly name = 'legalRevisionNoticeSweep' as const;
  readonly order = 110;

  constructor(
    private readonly legalRevisionNotice: LegalRevisionNoticeCommand,
    private readonly authMailOutbox: AuthMailOutboxWriter,
  ) {}

  run(now: Date) {
    return this.legalRevisionNotice.queueDueNotices(now, (tx, notice, queuedAt) =>
      this.authMailOutbox.appendLegalRevisionNotices(tx, notice, queuedAt),
    );
  }
}

// Last: the other tasks change what members see, and this only counts what already happened.
@Injectable()
export class ProductMetricPeriodsSweepTask implements LifecycleSweepTaskPort<'productMetricPeriods'> {
  readonly name = 'productMetricPeriods' as const;
  readonly order = 120;

  constructor(private readonly closePeriods: CloseProductMetricPeriodsCommand) {}

  run(now: Date) {
    return this.closePeriods.execute(now);
  }
}

export const LIFECYCLE_SWEEP_TASK_PROVIDERS = [
  MatchLifecycleTransitionSweepTask,
  ChatThreadLifecycleSweepTask,
  MatchHistoryMaterializationSweepTask,
  SeasonParticipantBackfillSweepTask,
  SocialSafetyBookmarkCleanupSweepTask,
  SupportTicketAutoCloseSweepTask,
  LegalRevisionNoticeSweepTask,
  ProductMetricPeriodsSweepTask,
] as const;
