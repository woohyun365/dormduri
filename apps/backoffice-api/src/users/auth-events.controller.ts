import { Controller, Get, Inject, Query } from '@nestjs/common';
import { countAuthEvents, readAuthEventPage, readSignupFunnel } from '@repo/account-data-access';
import {
  authEventDailyQuerySchema,
  authEventDailyResponseSchema,
  authEventListQuerySchema,
  authEventListResponseSchema,
  signupFunnelQuerySchema,
  signupFunnelResponseSchema,
  type AuthEventDailyQuery,
  type AuthEventDailyResponse,
  type AuthEventListQuery,
  type AuthEventListResponse,
  type SignupFunnelQuery,
  type SignupFunnelResponse,
} from '@repo/shared/backoffice';
import { RequirePermission } from '../access-control/route-access.js';
import { BackofficeRuntimePrisma } from '../platform/database/backoffice-prisma.js';
import { nextPageAfter, pageCursor } from '../platform/http/keyset-page.js';
import { ZodPipe } from '../platform/http/zod-pipe.js';
import { emailHashPrefix } from './user-detail-response.js';

/**
 * Auth events and the sign-up funnel (README §11). They name no member, address or full email hash, so reading them
 * writes no view audit. The module registers these fixed paths before `GET /users/:userId`, which would take them.
 */
@Controller('users')
export class AuthEventsController {
  constructor(@Inject(BackofficeRuntimePrisma) private readonly prisma: BackofficeRuntimePrisma) {}

  @Get('auth-events/daily')
  @RequirePermission('admin:user:read')
  async daily(
    @Query(new ZodPipe(authEventDailyQuerySchema)) { from, to }: AuthEventDailyQuery,
  ): Promise<AuthEventDailyResponse> {
    const counts = await countAuthEvents(this.prisma, { from, to });
    return authEventDailyResponseSchema.parse({ from, to, counts });
  }

  @Get('auth-events')
  @RequirePermission('admin:user:read')
  async list(
    @Query(new ZodPipe(authEventListQuerySchema)) query: AuthEventListQuery,
  ): Promise<AuthEventListResponse> {
    const { from, to, type, limit } = query;
    const rows = await readAuthEventPage(this.prisma, {
      from,
      to,
      type,
      limit,
      before: pageCursor(query),
    });
    return authEventListResponseSchema.parse({
      events: rows.map(({ id, type: eventType, severity, account, emailHash, createdAt }) => ({
        id,
        type: eventType,
        severity,
        occurredAt: createdAt.toISOString(),
        account,
        emailHashPrefix: emailHashPrefix(emailHash),
      })),
      nextPage: nextPageAfter(rows, limit, (row) => row.createdAt),
    });
  }

  @Get('signup-funnel')
  @RequirePermission('admin:user:read')
  async signupFunnel(
    @Query(new ZodPipe(signupFunnelQuerySchema)) { days }: SignupFunnelQuery,
  ): Promise<SignupFunnelResponse> {
    const now = await this.prisma.databaseNow();
    const steps = await readSignupFunnel(this.prisma, { days, now });
    return signupFunnelResponseSchema.parse({ days, measuredAt: now.toISOString(), ...steps });
  }
}
