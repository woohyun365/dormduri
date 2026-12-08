import { AuthenticatedUserGuard } from '../access/authenticated-user.guard.js';
import { AuthActorContextResolver } from '../application/auth-actor-context.resolver.js';
import { AuthPasswordHasher } from '../application/auth-password-hasher.service.js';
import { AuthPasswordVerifier } from '../application/auth-password-verifier.service.js';
import { AuthService } from '../application/auth.service.js';
import { AuthCredentialMetricsService } from '../credentials/auth-credential-metrics.service.js';
import { AuthPasswordPolicyService } from '../credentials/password-policy/auth-password-policy.service.js';
import { AuthSecurityEventService } from '../security-events/auth-security-event.service.js';
import { AuthSessionService } from '../sessions/auth-session.service.js';
import { RevokeUserSessionsCommand } from '../sessions/revoke-user-sessions.command.js';
import { AuthVerificationService } from '../verification/auth-verification.service.js';

// RevokeUserSessionsCommand is the user API command the back office user operations call to end every
// session of one member.
export const AUTH_EXPORTS = [
  AuthService,
  AuthActorContextResolver,
  AuthPasswordVerifier,
  AuthenticatedUserGuard,
  RevokeUserSessionsCommand,
];

// Auth capabilities that account-lifecycle registration composes in one signup transaction. Outside the
// account modules only the auth access port may be imported (apps/api/eslint.config.mjs).
export const AUTH_REGISTRATION_EXPORTS = [
  AuthPasswordHasher,
  AuthVerificationService,
  AuthSessionService,
  AuthPasswordPolicyService,
  AuthSecurityEventService,
  AuthCredentialMetricsService,
];
