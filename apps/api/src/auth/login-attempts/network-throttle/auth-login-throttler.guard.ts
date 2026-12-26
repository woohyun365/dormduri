import { createHash } from 'node:crypto';
import { Injectable, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerException,
  ThrottlerGuard,
  type ThrottlerLimitDetail,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { carriesMemberSession } from '../../access/member-session.js';
import { AuthLoginMetricsService } from '../auth-login-metrics.service.js';
import { AUTH_LOGIN_THROTTLE_ENABLED_METADATA } from './auth-login-throttle.decorator.js';
import {
  resolveAuthLoginThrottleScope,
  ROUTE_THROTTLER,
  SESSION_ADDRESS_LIMIT_MULTIPLIER,
  SESSION_ADDRESS_THROTTLER,
  SESSION_ADDRESS_WINDOW_MS,
} from './login-throttle.policy.js';

/**
 * Counts requests by address before authentication: the login limits, and the route limit of a request without a session
 * or on a public route. A request that carries a session is counted here only against the address limit over all routes;
 * AccountRequestThrottlerGuard counts its route limit once the account is known (AU-R165).
 */
@Injectable()
export class AuthLoginThrottlerGuard extends ThrottlerGuard {
  private readonly authReflector: Reflector;

  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly loginMetrics: AuthLoginMetricsService,
  ) {
    super(options, storageService, reflector);
    this.authReflector = reflector;
  }

  // A named throttler sets only `Retry-After-<name>`. Set the standard header too, so the error filter puts
  // `retryAfterSeconds` in the body and clients see the wait for the login IP limits as for other 429s.
  protected override async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    const { res } = this.getRequestResponse(context);
    this.setResponseHeader(res, 'Retry-After', detail.timeToBlockExpire);
    return super.throwThrottlingException(context, detail);
  }

  protected override async handleRequest(request: ThrottlerRequest): Promise<boolean> {
    const scope = resolveAuthLoginThrottleScope(request.throttler.name);
    if (
      scope &&
      !this.authReflector.getAllAndOverride<boolean>(AUTH_LOGIN_THROTTLE_ENABLED_METADATA, [
        request.context.getHandler(),
        request.context.getClass(),
      ])
    ) {
      return true;
    }

    if (
      request.throttler.name === ROUTE_THROTTLER &&
      carriesMemberSession(this.authReflector, request.context)
    ) {
      return this.countSessionAddress(request);
    }

    try {
      return await super.handleRequest(request);
    } catch (error) {
      if (error instanceof ThrottlerException && scope) {
        this.loginMetrics.recordThrottle(scope);
      }
      throw error;
    }
  }

  private async countSessionAddress(request: ThrottlerRequest): Promise<boolean> {
    const { throttler } = request;
    // The option of AuthModule is a number; a route's own limit is not the base of the address limit.
    const routeLimit = typeof throttler.limit === 'number' ? throttler.limit : request.limit;
    try {
      return await super.handleRequest({
        ...request,
        // Without headers of its own: the X-RateLimit headers of the response tell the member's account limit.
        throttler: { ...throttler, name: SESSION_ADDRESS_THROTTLER, setHeaders: false },
        limit: routeLimit * SESSION_ADDRESS_LIMIT_MULTIPLIER,
        ttl: SESSION_ADDRESS_WINDOW_MS,
        blockDuration: SESSION_ADDRESS_WINDOW_MS,
        generateKey: (_context, tracker, name) =>
          createHash('sha256').update(`${name}-${tracker}`).digest('hex'),
      });
    } catch (error) {
      if (error instanceof ThrottlerException) {
        this.loginMetrics.recordMemberThrottle('address_session');
      }
      throw error;
    }
  }
}
