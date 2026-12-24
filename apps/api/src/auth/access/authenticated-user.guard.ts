import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { forbiddenError, unauthorizedError } from '../../platform/http/api-error.js';
import {
  AUTH_ACCOUNT_RESTRICTED_CODE,
  AUTH_RECONSENT_REQUIRED_CODE,
  AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED_CODE,
} from '@repo/account-contract';
import {
  AUTH_ACCESS_METADATA_KEY,
  AUTH_RECONSENT_ALLOWED_METADATA_KEY,
  AUTH_REQUIRED_CAPABILITIES_METADATA_KEY,
  AUTH_RESTRICTED_ACCOUNT_ALLOWED_METADATA_KEY,
  AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY,
  type AuthAccessMode,
} from '../../platform/security/access/auth-access.decorator.js';
import type { AuthCapability } from '../../platform/security/access/auth-capability.js';
import { resolveBearerAuthToken } from '../../platform/security/access/auth-token.js';
import { AuthActorContextResolver } from '../application/auth-actor-context.resolver.js';
import type { AuthenticatedRequest } from '../../platform/security/access/auth-actor-context.types.js';
import { hasAuthRequestContext } from '../../platform/security/access/auth-request-context.js';
import {
  resolveAuthRequestContext,
  type AuthHttpRequestMetadata,
} from '../../platform/security/access/auth-request-context.decorator.js';

@Injectable()
export class AuthenticatedUserGuard implements CanActivate {
  constructor(
    private readonly authActorContextResolver: AuthActorContextResolver,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const accessMode = this.resolveAccessMode(context);
    if (accessMode === 'public') {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest & AuthHttpRequestMetadata>();
    const token = resolveBearerAuthToken(request.headers.authorization);
    if (accessMode === 'optional' && !token) {
      return true;
    }

    const requestContext = resolveAuthRequestContext(request);
    const authUser = await (hasAuthRequestContext(requestContext)
      ? this.authActorContextResolver.resolveCurrentUserContext(token, requestContext)
      : this.authActorContextResolver.resolveCurrentUserContext(token));

    if (!authUser && accessMode === 'optional') {
      return true;
    }

    if (!authUser) {
      throw unauthorizedError('UNAUTHENTICATED', '로그인이 필요합니다.');
    }

    // A synthetic account reaches only the routes marked for it, so it never enters another member's data or the
    // member lists (D-ADB10).
    if (authUser.accountKind !== 'MEMBER' && !this.allowsSyntheticAccount(context)) {
      throw forbiddenError(
        AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED_CODE,
        '점검용 계정은 이 기능을 쓸 수 없어요.',
      );
    }

    // A suspended or banned member reaches only the routes marked for them (AU-R164). They are not asked to consent
    // again meanwhile: an appeal must not wait for a consent, and the gate below meets them once the restriction ends.
    if (authUser.restriction) {
      if (!this.allowsRestrictedAccount(context)) {
        throw forbiddenError(
          AUTH_ACCOUNT_RESTRICTED_CODE,
          '이용이 정지된 계정은 이 기능을 쓸 수 없어요.',
        );
      }
    } else if (authUser.reconsentRequired && !this.allowsPendingReconsent(context)) {
      // Until the member consents again, a resolved session reaches only the reconsent-allowed routes (AU-R156).
      throw forbiddenError(
        AUTH_RECONSENT_REQUIRED_CODE,
        '바뀐 약관에 다시 동의해야 이용할 수 있어요.',
      );
    }

    const requiredCapabilities = this.resolveRequiredCapabilities(context);
    if (!hasRequiredCapabilities(authUser.capabilities, requiredCapabilities)) {
      throw forbiddenError('INSUFFICIENT_CAPABILITY', '요청을 수행할 권한이 없습니다.', {
        requiredCapabilities,
      });
    }

    request.authUser = authUser;
    return true;
  }

  private resolveAccessMode(context: ExecutionContext): AuthAccessMode {
    return (
      this.reflector.getAllAndOverride<AuthAccessMode>(AUTH_ACCESS_METADATA_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'protected'
    );
  }

  private allowsPendingReconsent(context: ExecutionContext): boolean {
    return (
      this.reflector.getAllAndOverride<boolean>(AUTH_RECONSENT_ALLOWED_METADATA_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) === true
    );
  }

  private allowsRestrictedAccount(context: ExecutionContext): boolean {
    return (
      this.reflector.getAllAndOverride<boolean>(AUTH_RESTRICTED_ACCOUNT_ALLOWED_METADATA_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) === true
    );
  }

  private allowsSyntheticAccount(context: ExecutionContext): boolean {
    return (
      this.reflector.getAllAndOverride<boolean>(AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) === true
    );
  }

  private resolveRequiredCapabilities(context: ExecutionContext): readonly AuthCapability[] {
    const classCapabilities =
      this.reflector.get<readonly AuthCapability[]>(
        AUTH_REQUIRED_CAPABILITIES_METADATA_KEY,
        context.getClass(),
      ) ?? [];
    const handlerCapabilities =
      this.reflector.get<readonly AuthCapability[]>(
        AUTH_REQUIRED_CAPABILITIES_METADATA_KEY,
        context.getHandler(),
      ) ?? [];

    return [...classCapabilities, ...handlerCapabilities];
  }
}

function hasRequiredCapabilities(
  actorCapabilities: readonly AuthCapability[],
  requiredCapabilities: readonly AuthCapability[],
) {
  if (requiredCapabilities.length === 0) {
    return true;
  }

  const actorCapabilitySet = new Set(actorCapabilities);
  return requiredCapabilities.every((capability) => actorCapabilitySet.has(capability));
}
