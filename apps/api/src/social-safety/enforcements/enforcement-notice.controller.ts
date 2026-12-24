import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  enforcementNoticeSchema,
  listEnforcementNoticesQuerySchema,
  type ListEnforcementNoticesQuery,
} from '@repo/safety-contract';
import {
  AllowRestrictedAccount,
  AllowSyntheticAccount,
  RequireCapability,
} from '../../platform/security/access/auth-access.decorator.js';
import { CurrentUser } from '../../platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import { parsePathParam, parseQueryObject } from '../../platform/http/zod-request.js';
import { ZodRequestPipe } from '../../platform/http/zod-request.pipe.js';
import { EnforcementNoticeService } from './application/enforcement-notice.service.js';

const enforcementNoticeIdPathSchema = enforcementNoticeSchema.shape.id;

@Controller('api/enforcements')
@RequireCapability()
export class EnforcementNoticeController {
  constructor(private readonly service: EnforcementNoticeService) {}

  // A synthetic account reads its own empty list to check that this read path is up (account.md AC-R19).
  @Get()
  @AllowRestrictedAccount()
  @AllowSyntheticAccount()
  listOwn(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Query(
      new ZodRequestPipe((query: unknown) =>
        parseQueryObject(listEnforcementNoticesQuerySchema, query, {
          code: 'INVALID_ENFORCEMENT_NOTICE_LIST_QUERY',
          errorMessage: '이용 제한 내역 요청이 올바르지 않습니다.',
        }),
      ),
    )
    parsed: ListEnforcementNoticesQuery,
  ) {
    return this.service.listOwn(authUser, parsed);
  }

  @Get(':enforcementNoticeId')
  @AllowRestrictedAccount()
  getOwn(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Param(
      'enforcementNoticeId',
      new ZodRequestPipe((enforcementNoticeId: unknown) =>
        parsePathParam(enforcementNoticeIdPathSchema, enforcementNoticeId, {
          code: 'INVALID_ENFORCEMENT_NOTICE_ID',
          errorMessage: '이용 제한 내역 ID가 올바르지 않습니다.',
          fieldName: 'enforcementNoticeId',
        }),
      ),
    )
    parsed: string,
  ) {
    return this.service.getOwn(authUser, parsed);
  }
}
