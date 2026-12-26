export interface AuthRequestContext {
  requestIp?: string | null;
  userAgent?: string | null;
  /** Raw client kind header (AUTH_CLIENT_KIND_HEADER); sessions read it for the device list only. */
  clientKind?: string | null;
  /** The client said it handles a restricted session (AUTH_RESTRICTED_SESSION_HEADER); absent means it does not. */
  acceptsRestrictedSession?: true;
}

export function normalizeAuthRequestContext(
  requestIpOrContext?: string | null | AuthRequestContext,
  userAgent?: string | null,
): AuthRequestContext {
  if (
    typeof requestIpOrContext === 'object' &&
    requestIpOrContext !== null &&
    ('requestIp' in requestIpOrContext || 'userAgent' in requestIpOrContext)
  ) {
    return {
      requestIp: requestIpOrContext.requestIp ?? null,
      userAgent: requestIpOrContext.userAgent ?? null,
    };
  }

  return {
    requestIp: typeof requestIpOrContext === 'string' ? requestIpOrContext : null,
    userAgent: userAgent ?? null,
  };
}

export function hasAuthRequestContext(context: AuthRequestContext | undefined): boolean {
  return Boolean(context?.requestIp || context?.userAgent);
}
