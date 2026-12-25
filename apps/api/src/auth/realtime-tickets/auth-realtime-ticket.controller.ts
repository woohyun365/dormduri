import { Controller, Post } from '@nestjs/common';
import type { RealtimeTicketResponse } from '@repo/shared/realtime';
import { tooManyRequestsError, unauthorizedError } from '../../platform/http/api-error.js';
import { RealtimeConnectionLimiterService } from '../../realtime/connection/realtime-connection-limiter.service.js';
import { RealtimeMetricsService } from '../../realtime/observability/realtime.metrics.js';
import {
  AllowSyntheticAccount,
  RequireCapability,
} from '../../platform/security/access/auth-access.decorator.js';
import { AuthRequestMetadata } from '../../platform/security/access/auth-request-context.decorator.js';
import { CurrentUser } from '../../platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import type { AuthRequestContext } from '../../platform/security/access/auth-request-context.js';
import { AuthRealtimeTicketService } from './auth-realtime-ticket.service.js';

/**
 * The realtime ticket route (realtime platform plan D-RT3, Owner RT2R-Q1). The Web BFF calls it with the signed-in
 * session; the global guard refuses a suspended or banned member and one who owes reconsent. A synthetic account may take
 * a ticket (D-RT15, AC-R19) and the namespace decides whether it connects. The IP limit keys on the HTTP trust address
 * (`req.ip`, D-RT13); the realtime trust governs only the socket handshake.
 */
@Controller('api/realtime')
@RequireCapability()
export class AuthRealtimeTicketController {
  constructor(
    private readonly tickets: AuthRealtimeTicketService,
    private readonly limiter: RealtimeConnectionLimiterService,
    private readonly metrics: RealtimeMetricsService,
  ) {}

  @Post('tickets')
  @AllowSyntheticAccount()
  async issueRealtimeTicket(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ): Promise<RealtimeTicketResponse> {
    const sessionId = authUser.sessionId;
    if (!sessionId) {
      throw unauthorizedError('UNAUTHENTICATED', '로그인이 필요합니다.');
    }

    const rateLimit = this.limiter.consumeTicket({
      userId: authUser.id,
      ip: requestContext.requestIp ?? 'unknown',
    });
    if (!rateLimit.allowed) {
      this.metrics.recordTicketRateLimitRejection(rateLimit.scope);
      throw tooManyRequestsError(
        'REALTIME_RATE_LIMITED',
        '실시간 연결 요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
        { retryAfterSeconds: rateLimit.retryAfterSeconds, scope: rateLimit.scope },
      );
    }

    return this.tickets.issueTicket({ userId: authUser.id, sessionId });
  }
}
