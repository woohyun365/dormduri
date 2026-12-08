import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthRequestContext } from '../domain/auth-request-context.js';

/** Node lower-cases incoming header names; this is `AUTH_CLIENT_KIND_HEADER` as it arrives. */
export const AUTH_CLIENT_KIND_REQUEST_HEADER = 'x-auth-client-kind';

export interface AuthHttpRequestMetadata {
  headers: {
    'user-agent'?: string | string[];
    [AUTH_CLIENT_KIND_REQUEST_HEADER]?: string | string[];
  };
  ip?: string;
  get?: (name: 'user-agent') => string | undefined;
}

export function resolveAuthRequestContext(request: AuthHttpRequestMetadata): AuthRequestContext {
  const headerUserAgent = request.headers['user-agent'];
  const clientKind = request.headers[AUTH_CLIENT_KIND_REQUEST_HEADER];

  return {
    requestIp: request.ip ?? null,
    userAgent:
      typeof request.get === 'function'
        ? (request.get('user-agent') ?? null)
        : typeof headerUserAgent === 'string'
          ? headerUserAgent
          : null,
    ...(typeof clientKind === 'string' ? { clientKind } : {}),
  };
}

export const AuthRequestMetadata = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthRequestContext =>
    resolveAuthRequestContext(context.switchToHttp().getRequest<AuthHttpRequestMetadata>()),
);
