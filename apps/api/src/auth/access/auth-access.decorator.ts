import { SetMetadata, applyDecorators } from '@nestjs/common';
import type { AuthCapability } from './auth-capability.js';

export const AUTH_ACCESS_METADATA_KEY = 'auth:access';
export const AUTH_REQUIRED_CAPABILITIES_METADATA_KEY = 'auth:required-capabilities';
export const AUTH_RECONSENT_ALLOWED_METADATA_KEY = 'auth:reconsent-allowed';

export type AuthAccessMode = 'public' | 'optional' | 'protected';

export function Public() {
  return SetMetadata(AUTH_ACCESS_METADATA_KEY, 'public' satisfies AuthAccessMode);
}

export function OptionalAuth() {
  return SetMetadata(AUTH_ACCESS_METADATA_KEY, 'optional' satisfies AuthAccessMode);
}

export function RequireCapability(...capabilities: readonly AuthCapability[]) {
  return applyDecorators(
    SetMetadata(AUTH_ACCESS_METADATA_KEY, 'protected' satisfies AuthAccessMode),
    SetMetadata(AUTH_REQUIRED_CAPABILITIES_METADATA_KEY, [...capabilities]),
  );
}

/**
 * Lets a signed-in member who owes reconsent through (AU-R156): reading the session, signing out, the reconsent
 * routes and account deletion. Every other route that resolves a session refuses that member until they consent.
 * Public routes resolve no session and need no mark.
 */
export function AllowPendingReconsent() {
  return SetMetadata(AUTH_RECONSENT_ALLOWED_METADATA_KEY, true);
}
