import { Injectable } from '@nestjs/common';
import type { EnforcementNoticeDetailResponse } from '@repo/safety-contract';
import type { AuthenticatedUserContext } from '../../../platform/security/access/auth-actor-context.types.js';
import { PrismaService } from '../../../platform/database/prisma.service.js';
import { MemberAppealQuery } from '../../queries/member-appeal.query.js';
import { RecordSeasonQuery } from '../../queries/record-season.query.js';
import { enforcementErrors } from '../errors/enforcement.errors.js';
import { EnforcementNoticePresenter } from '../presenters/enforcement-notice.presenter.js';
import { EnforcementNoticeRepository } from '../repositories/enforcement-notice.repository.js';

@Injectable()
export class EnforcementNoticeDetailQuery {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: EnforcementNoticeRepository,
    private readonly appealQuery: MemberAppealQuery,
    private readonly seasonQuery: RecordSeasonQuery,
    private readonly presenter: EnforcementNoticePresenter,
  ) {}

  async getOwn(
    authUser: AuthenticatedUserContext,
    enforcementNoticeId: string,
  ): Promise<EnforcementNoticeDetailResponse> {
    const record = await this.repository.findOwnByNoticeId({
      enforcementNoticeId,
      userId: authUser.id,
    });
    if (!record) {
      throw enforcementErrors.enforcementNoticeNotFound();
    }

    const [now, seasons, appeal, fromAppealDecision] = await Promise.all([
      this.prisma.getDatabaseNow(),
      this.seasonQuery.findByIds(record.seasonId ? [record.seasonId] : []),
      this.appealQuery.findLatestOwn({
        relatedEntityId: enforcementNoticeId,
        appealCategories: ['SANCTION', 'TEMPORARY_RESTRICTION'],
        requesterUserId: authUser.id,
      }),
      this.appealQuery.isFromAppealDecision({
        targetUserId: authUser.id,
        operatorAuditEventId: record.operatorAuditEventId,
      }),
    ]);
    return this.presenter.toDetailResponse({
      record,
      season: seasons[0] ?? null,
      appeal,
      fromAppealDecision,
      now,
    });
  }
}
