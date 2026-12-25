import { SetMetadata, applyDecorators } from '@nestjs/common';
import type { AuthCapability } from './auth-capability.js';

export const AUTH_ACCESS_METADATA_KEY = 'auth:access';
export const AUTH_REQUIRED_CAPABILITIES_METADATA_KEY = 'auth:required-capabilities';
export const AUTH_RECONSENT_ALLOWED_METADATA_KEY = 'auth:reconsent-allowed';
export const AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY = 'auth:synthetic-account-allowed';
export const AUTH_RESTRICTED_ACCOUNT_ALLOWED_METADATA_KEY = 'auth:restricted-account-allowed';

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

/**
 * Lets a synthetic account (CD smoke, cron, Owner check; D-ADB10) through. Every other route that resolves a session,
 * optional ones included, refuses a synthetic actor: the marked routes read the session, sign out, change the
 * password, list devices and end other devices' sessions, read the current user and dismiss its notices, reconsent,
 * read the home dashboard and take a realtime ticket. None of them reads another member's data. The ticket opens a
 * socket only on a namespace registered to admit synthetic accounts (D-RT15). Season and notice guides are public
 * routes and resolve no session.
 */
export function AllowSyntheticAccount() {
  return SetMetadata(AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY, true);
}

/**
 * Lets a suspended or banned member through (AU-R164): reading the session, signing out, their own enforcement notices
 * and their own support tickets. Every other route that resolves a session refuses that member. Mark the handler, not
 * the class, so a route added to a controller stays closed until it is marked itself.
 */
export function AllowRestrictedAccount() {
  return SetMetadata(AUTH_RESTRICTED_ACCOUNT_ALLOWED_METADATA_KEY, true);
}
