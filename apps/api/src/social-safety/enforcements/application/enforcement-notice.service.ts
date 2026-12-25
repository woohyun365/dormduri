import { Injectable } from '@nestjs/common';
import type { ListEnforcementNoticesQuery } from '@repo/safety-contract';
import type { AuthenticatedUserContext } from '../../../platform/security/access/auth-actor-context.types.js';
import { EnforcementNoticeDetailQuery } from '../queries/enforcement-notice-detail.query.js';
import { EnforcementNoticeListQuery } from '../queries/enforcement-notice-list.query.js';

@Injectable()
export class EnforcementNoticeService {
  constructor(
    private readonly noticeListQuery: EnforcementNoticeListQuery,
    private readonly noticeDetailQuery: EnforcementNoticeDetailQuery,
  ) {}

  listOwn(authUser: AuthenticatedUserContext, query: ListEnforcementNoticesQuery) {
    return this.noticeListQuery.listOwn(authUser, query);
  }

  getOwn(authUser: AuthenticatedUserContext, enforcementNoticeId: string) {
    return this.noticeDetailQuery.getOwn(authUser, enforcementNoticeId);
  }
}
