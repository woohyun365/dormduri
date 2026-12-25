import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  realtimeConnectionFailureSignalSchema,
  type RealtimeConnectionFailureSignal,
} from '@repo/shared/realtime';
import { parseRequestBody } from '../../platform/http/zod-request.js';
import { ZodRequestPipe } from '../../platform/http/zod-request.pipe.js';
import { RealtimeMetricsService } from '../../realtime/observability/realtime.metrics.js';
import { Public } from '../../platform/security/access/auth-access.decorator.js';

/**
 * Failed realtime connections the browser reports through the Web BFF (D-RT14): a blocked websocket never reaches the
 * server, so the browser is the only one that can tell. The route reads the reason and nothing else; the client
 * address only feeds the limit (`req.ip` under the HTTP trust proxy) and is never logged or counted.
 */
@Controller('api/realtime')
export class RealtimeConnectionFailureController {
  constructor(private readonly metrics: RealtimeMetricsService) {}

  @Post('connection-failures')
  @Public()
  // 60 a minute per address, the same as the account journey signal: members behind one campus address still get their
  // signals through, and abuse can add at most 60 a minute per address.
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @HttpCode(200)
  recordConnectionFailure(
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(realtimeConnectionFailureSignalSchema, body),
      ),
    )
    signal: RealtimeConnectionFailureSignal,
  ): { success: true } {
    this.metrics.recordClientConnectionFailure(signal.reason);
    return { success: true };
  }
}
