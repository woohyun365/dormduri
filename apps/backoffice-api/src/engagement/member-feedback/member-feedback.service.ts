import type { MemberFeedbackNotesResponse, MemberFeedbackResponse } from '@repo/shared/backoffice';
import { adminActor, type AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import type { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import { addMs, HOUR_MS, type Clock } from '#platform/time/clock.js';
import { isoDate, notesOfShownPeriods, summarizeFeedback } from './feedback-periods.js';

/** Korea keeps UTC+9 all year. */
const KOREA_OFFSET_MS = 9 * HOUR_MS;

const PERIOD = {
  survey: true,
  question: true,
  startsOn: true,
  endsOn: true,
  counts: { select: { choice: true, count: true } },
} as const;

/** What members answered (README §18). It names no member, so reading it records no view (OA-R12). */
export class MemberFeedbackService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly clock: Clock,
  ) {}

  async counts(): Promise<MemberFeedbackResponse> {
    const periods = await this.prisma.memberFeedbackPeriod.findMany({ select: PERIOD });
    return summarizeFeedback(periods, this.today());
  }

  async notes(): Promise<MemberFeedbackNotesResponse> {
    const periods = await this.prisma.memberFeedbackPeriod.findMany({
      where: { notes: { some: {} } },
      orderBy: { startsOn: 'desc' },
      select: { ...PERIOD, notes: { select: { id: true, body: true } } },
    });
    return notesOfShownPeriods(periods, this.today());
  }

  /** The audit row keeps the period of the note and nothing of what it said (OA-R12). */
  async deleteNote(session: AdminRequestSession, noteId: string, requestId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const note = await tx.memberFeedbackNote.findUnique({
        where: { id: noteId },
        select: { period: { select: { startsOn: true, endsOn: true } } },
      });
      const deleted = await tx.memberFeedbackNote.deleteMany({ where: { id: noteId } });
      if (note === null || deleted.count !== 1) throw new BackofficeApiError('not_found');
      await this.audit.record(tx, {
        ...adminActor({ ...session, requestId }),
        action: 'MEMBER_FEEDBACK_NOTE_DELETE',
        result: 'SUCCEEDED',
        metadata: {
          startsOn: isoDate(note.period.startsOn),
          endsOn: isoDate(note.period.endsOn),
        },
      });
    });
  }

  private today(): string {
    return isoDate(addMs(this.clock.now(), KOREA_OFFSET_MS));
  }
}
