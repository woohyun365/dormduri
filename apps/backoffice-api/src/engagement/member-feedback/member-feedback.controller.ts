import { Controller, Get, Inject } from '@nestjs/common';
import type { MemberFeedbackResponse } from '@repo/shared/backoffice';
import { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { RequirePermission } from '#platform/security/route-access.js';
import { addMs, Clock, HOUR_MS } from '#platform/time/clock.js';
import { summarizeFeedback } from './feedback-periods.js';

/** Korea keeps UTC+9 all year. */
const KOREA_OFFSET_MS = 9 * HOUR_MS;

/** What members answered, as counts per ended period (README §18). It names no member, so it records no view. */
@Controller('member-feedback')
export class MemberFeedbackController {
  constructor(
    @Inject(BackofficeRuntimePrisma) private readonly prisma: BackofficeRuntimePrisma,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  @Get()
  @RequirePermission('admin:feedback:read')
  async read(): Promise<MemberFeedbackResponse> {
    const today = addMs(this.clock.now(), KOREA_OFFSET_MS).toISOString().slice(0, 10);
    const periods = await this.prisma.memberFeedbackPeriod.findMany({
      select: {
        survey: true,
        question: true,
        startsOn: true,
        endsOn: true,
        counts: { select: { choice: true, count: true } },
      },
    });
    return summarizeFeedback(periods, today);
  }
}
