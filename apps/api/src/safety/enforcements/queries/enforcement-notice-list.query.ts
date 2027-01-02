import { Injectable } from '@nestjs/common';
import type {
  EnforcementNoticeListResponse,
  ListEnforcementNoticesQuery,
} from '@repo/safety-contract';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { RecordSeasonQuery } from '../../queries/record-season.query.js';
import { EnforcementNoticePresenter } from '../presenters/enforcement-notice.presenter.js';
import { EnforcementNoticeRepository } from '../repositories/enforcement-notice.repository.js';
import { decodeEnforcementNoticeListCursor } from './enforcement-notice-list.cursor.js';

@Injectable()
export class EnforcementNoticeListQuery {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: EnforcementNoticeRepository,
    private readonly seasonQuery: RecordSeasonQuery,
    private readonly presenter: EnforcementNoticePresenter,
  ) {}

  async listOwn(
    authUser: AuthenticatedUserContext,
    query: ListEnforcementNoticesQuery,
  ): Promise<EnforcementNoticeListResponse> {
    const now = await this.prisma.getDatabaseNow();
    const records = await this.repository.findForUser({
      userId: authUser.id,
      cursor: decodeEnforcementNoticeListCursor(query.cursor),
      limit: query.limit,
      now,
      status: query.status,
      seasonId: query.seasonId,
      seasonScope: query.seasonScope,
      year: query.year,
    });
    const seasons = await this.seasonQuery.findByIds([
      ...new Set(records.flatMap(({ seasonId }) => (seasonId === null ? [] : [seasonId]))),
    ]);

    return this.presenter.toListResponse({ records, seasons, limit: query.limit, now });
  }
}
