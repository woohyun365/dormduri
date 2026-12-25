import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  authJourneySignalRequestSchema,
  type AuthJourneySignalRequest,
} from '@repo/account-contract';
import { parseRequestBody } from '../../platform/http/zod-request.js';
import { ZodRequestPipe } from '../../platform/http/zod-request.pipe.js';
import { Public } from '../../platform/security/access/auth-access.decorator.js';
import { AuthJourneyMetricsService } from '../observability/auth-journey-metrics.service.js';

/**
 * Browser-only journey steps the Web BFF forwards (D-PO7). The route reads the step name and nothing else; the
 * client address only feeds the limit (trust proxy `req.ip`) and is never logged or counted.
 */
@Controller('auth/journey')
export class AuthJourneyController {
  constructor(private readonly journeyMetrics: AuthJourneyMetricsService) {}

  @Post('signal')
  @Public()
  // 60 a minute per address (Owner DJ-Q4): students behind one address still get their signals through, and abuse
  // can add at most 60 a minute per address.
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @HttpCode(200)
  recordSignal(
    @Body(
      new ZodRequestPipe((body: unknown) => parseRequestBody(authJourneySignalRequestSchema, body)),
    )
    parsed: AuthJourneySignalRequest,
  ): { success: true } {
    this.journeyMetrics.recordBrowserSignal(parsed.step);
    return { success: true };
  }
}
