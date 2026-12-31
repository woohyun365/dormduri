import { describe, expect, it, vi } from 'vitest';
import {
  ChatThreadLifecycleSweepTask,
  LIFECYCLE_SWEEP_TASK_PROVIDERS,
  LegalRevisionNoticeSweepTask,
  MatchHistoryMaterializationSweepTask,
  MatchLifecycleTransitionSweepTask,
  ProductMetricPeriodsSweepTask,
  SeasonParticipantBackfillSweepTask,
  SocialSafetyBookmarkCleanupSweepTask,
  SupportTicketAutoCloseSweepTask,
} from './lifecycle-sweep-tasks.adapter.js';

describe('lifecycle sweep task adapters', () => {
  const now = new Date('2026-06-01T00:00:00.000Z');

  it('preserves the canonical sweep provider order', () => {
    expect(LIFECYCLE_SWEEP_TASK_PROVIDERS).toEqual([
      MatchLifecycleTransitionSweepTask,
      ChatThreadLifecycleSweepTask,
      MatchHistoryMaterializationSweepTask,
      SeasonParticipantBackfillSweepTask,
      SocialSafetyBookmarkCleanupSweepTask,
      SupportTicketAutoCloseSweepTask,
      LegalRevisionNoticeSweepTask,
      ProductMetricPeriodsSweepTask,
    ]);
  });

  it('adapts each existing domain sweep call behind a named task port', async () => {
    const matchLifecycleSweep = {
      sweepMatchLifecycleTransitions: vi.fn().mockResolvedValue({
        expiredRequests: 1,
        expiredUnmatchRequests: 2,
        seasonEndedActiveMatches: 3,
      }),
    };
    const matchHistoryMaterialization = {
      materializeEndedSeasonHistory: vi
        .fn()
        .mockResolvedValue({ processedSeasons: 4, rebuiltEntries: 5 }),
    };
    const chatLifecycleSweep = {
      sweepThreadLifecycle: vi.fn().mockResolvedValue({ scannedCount: 6, updatedCount: 7 }),
    };
    const seasonParticipantsService = {
      backfillCurrentSeasonParticipants: vi.fn().mockResolvedValue([
        {
          campus: 'CHUNCHEON',
          seasonId: 'season-1',
          eligibleUserCount: 8,
          createdCount: 9,
          existingCount: 10,
        },
      ]),
    };
    const bookmarkLifecycleService = {
      expireEndedSeasonBookmarks: vi.fn().mockResolvedValue({ scannedCount: 11, expiredCount: 10 }),
    };
    const closeIdleTickets = { execute: vi.fn().mockResolvedValue({ closedCount: 12 }) };
    // The legal command calls the appender once per due version inside its transaction.
    const legalRevisionNotice = {
      queueDueNotices: vi.fn(
        async (
          at: Date,
          append: (
            tx: unknown,
            notice: { legalVersionId: string },
            queuedAt: Date,
          ) => Promise<number>,
        ) => ({
          noticedVersions: 1,
          queuedMails: await append('tx-1', { legalVersionId: 'version-1' }, at),
        }),
      ),
    };
    const authMailOutbox = {
      appendLegalRevisionNotices: vi.fn().mockResolvedValue(31),
    };
    const closePeriods = {
      execute: vi.fn().mockResolvedValue({ closedDays: 13, closedWeeks: 14 }),
    };
    const tasks = [
      new MatchLifecycleTransitionSweepTask(matchLifecycleSweep),
      new ChatThreadLifecycleSweepTask(chatLifecycleSweep),
      new MatchHistoryMaterializationSweepTask(matchHistoryMaterialization as never),
      new SeasonParticipantBackfillSweepTask(seasonParticipantsService as never),
      new SocialSafetyBookmarkCleanupSweepTask(bookmarkLifecycleService as never),
      new SupportTicketAutoCloseSweepTask(closeIdleTickets as never),
      new LegalRevisionNoticeSweepTask(legalRevisionNotice as never, authMailOutbox as never),
      new ProductMetricPeriodsSweepTask(closePeriods as never),
    ];

    await expect(Promise.all(tasks.map((task) => task.run(now)))).resolves.toEqual([
      { expiredRequests: 1, expiredUnmatchRequests: 2, seasonEndedActiveMatches: 3 },
      { scannedCount: 6, updatedCount: 7 },
      { processedSeasons: 4, rebuiltEntries: 5 },
      [
        {
          campus: 'CHUNCHEON',
          seasonId: 'season-1',
          eligibleUserCount: 8,
          createdCount: 9,
          existingCount: 10,
        },
      ],
      { scannedCount: 11, expiredCount: 10 },
      { closedCount: 12 },
      { noticedVersions: 1, queuedMails: 31 },
      { closedDays: 13, closedWeeks: 14 },
    ]);
    expect(tasks.map((task) => task.name)).toEqual([
      'matchTransitions',
      'threadTransitions',
      'matchHistory',
      'participantBackfill',
      'socialSafetyBookmarkCleanupSweep',
      'supportTicketAutoClose',
      'legalRevisionNoticeSweep',
      'productMetricPeriods',
    ]);
    expect(tasks.map((task) => task.order)).toEqual([10, 20, 30, 40, 45, 50, 110, 120]);
    expect(matchLifecycleSweep.sweepMatchLifecycleTransitions).toHaveBeenCalledWith(now);
    expect(matchHistoryMaterialization.materializeEndedSeasonHistory).toHaveBeenCalledWith(now);
    expect(chatLifecycleSweep.sweepThreadLifecycle).toHaveBeenCalledWith(now);
    expect(seasonParticipantsService.backfillCurrentSeasonParticipants).toHaveBeenCalledWith(now);
    expect(bookmarkLifecycleService.expireEndedSeasonBookmarks).toHaveBeenCalledWith(now);
    expect(closeIdleTickets.execute).toHaveBeenCalledWith(now);
    expect(closePeriods.execute).toHaveBeenCalledWith(now);
    expect(legalRevisionNotice.queueDueNotices).toHaveBeenCalledWith(now, expect.any(Function));
    expect(authMailOutbox.appendLegalRevisionNotices).toHaveBeenCalledWith(
      'tx-1',
      { legalVersionId: 'version-1' },
      now,
    );
  });
});
