import { Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerException,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { AuthenticatedRequest } from '#platform/security/access/auth-actor-context.types.js';
import { AuthLoginMetricsService } from '../login-attempts/auth-login-metrics.service.js';
import { ROUTE_THROTTLER } from '../login-attempts/network-throttle/login-throttle.policy.js';
import { carriesMemberSession } from './member-session.js';

/**
 * Counts the route limit of a signed-in member by account (AU-R165), so members on one network do not share it. It runs
 * after AuthenticatedUserGuard; AuthLoginThrottlerGuard has already counted every request by address.
 */
@Injectable()
export class AccountRequestThrottlerGuard extends ThrottlerGuard {
  private readonly accessReflector: Reflector;

  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly loginMetrics: AuthLoginMetricsService,
  ) {
    super(options, storageService, reflector);
    this.accessReflector = reflector;
  }

  protected override async handleRequest(request: ThrottlerRequest): Promise<boolean> {
    if (
      request.throttler.name !== ROUTE_THROTTLER ||
      !carriesMemberSession(this.accessReflector, request.context)
    ) {
      return true;
    }

    const { authUser } = request.context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!authUser) {
      // An optional route lets a refused session through as signed out. Sessions expire while members are away, so one
      // address may send many: only the address limit of AuthLoginThrottlerGuard counts them.
      return true;
    }

    try {
      return await super.handleRequest({ ...request, getTracker: () => `account:${authUser.id}` });
    } catch (error) {
      if (error instanceof ThrottlerException) {
        this.loginMetrics.recordMemberThrottle('account');
      }
      throw error;
    }
  }
}
