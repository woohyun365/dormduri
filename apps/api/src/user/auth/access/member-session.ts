import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import {
  AUTH_ACCESS_METADATA_KEY,
  type AuthAccessMode,
} from '#platform/security/access/auth-access.decorator.js';
import type { AuthenticatedRequest } from '#platform/security/access/auth-actor-context.types.js';
import { resolveBearerAuthToken } from '#platform/security/access/auth-token.js';
import { parseOpaqueToken } from '../sessions/opaque-token.js';

/** A route without an access mark needs a session. */
export function resolveAuthAccessMode(
  reflector: Reflector,
  context: ExecutionContext,
): AuthAccessMode {
  return (
    reflector.getAllAndOverride<AuthAccessMode>(AUTH_ACCESS_METADATA_KEY, [
      context.getHandler(),
      context.getClass(),
    ]) ?? 'protected'
  );
}

/**
 * Whether the route reads the member of the request and the request carries a token in the session format. The session
 * itself is not confirmed here.
 */
export function carriesMemberSession(reflector: Reflector, context: ExecutionContext): boolean {
  if (resolveAuthAccessMode(reflector, context) === 'public') {
    return false;
  }
  const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
  return parseOpaqueToken(resolveBearerAuthToken(request.headers.authorization)) !== null;
}
