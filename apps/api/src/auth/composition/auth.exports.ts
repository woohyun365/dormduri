import { AuthenticatedUserGuard } from '../access/authenticated-user.guard.js';
import { AuthActorContextResolver } from '../application/auth-actor-context.resolver.js';
import { AuthAddressRecordEraser } from '../application/auth-address-record-eraser.service.js';
import { AuthPasswordHasher } from '../application/auth-password-hasher.service.js';
import { AuthPasswordVerifier } from '../application/auth-password-verifier.service.js';
import { AuthService } from '../application/auth.service.js';
import { AuthCredentialMetricsService } from '../credentials/auth-credential-metrics.service.js';
import { AuthPasswordPolicyService } from '../credentials/password-policy/auth-password-policy.service.js';
import { AuthSecurityEventService } from '../security-events/auth-security-event.service.js';
import { AccountSessionEndSignal } from '../sessions/account-session-end-signal.js';
import { AuthSessionService } from '../sessions/auth-session.service.js';
import { RevokeUserSessionsCommand } from '../sessions/revoke-user-sessions.command.js';
import { AuthVerificationService } from '../verification/auth-verification.service.js';
import { AuthMailOutboxWriter } from '../mail/auth-mail-outbox-writer.service.js';
import { AuthJourneyMetricsService } from '../observability/auth-journey-metrics.service.js';
import { REALTIME_CONNECTION_STANDING_PORT } from '../../realtime/lifetime/realtime-connection-standing.port.js';
import { REALTIME_TICKET_CONSUMER_PORT } from '../../realtime/connection/realtime-ticket-consumer.port.js';

// RevokeUserSessionsCommand is the user API command the back office user operations call to end every
// session of one member. A module that registers a realtime namespace imports AuthModule for the ticket
// consumer port its gateway injects (D-RT3). AppModule passes AuthModule to the realtime connection lifetime for
// the standing port.
export const AUTH_EXPORTS = [
  AuthService,
  AuthActorContextResolver,
  AuthPasswordVerifier,
  AuthAddressRecordEraser,
  AuthenticatedUserGuard,
  RevokeUserSessionsCommand,
  REALTIME_TICKET_CONSUMER_PORT,
  REALTIME_CONNECTION_STANDING_PORT,
];

// Auth capabilities that account-lifecycle registration composes in one signup transaction. Outside the
// account modules only the auth access port may be imported (apps/api/context-manifest.json).
export const AUTH_REGISTRATION_EXPORTS = [
  AuthPasswordHasher,
  AuthVerificationService,
  AuthSessionService,
  AuthPasswordPolicyService,
  AuthSecurityEventService,
  AuthCredentialMetricsService,
  AuthJourneyMetricsService,
];

// The auth mail outbox the lifecycle sweep (an assembly root) hands to the legal revision notice, which
// queues one notice mail per member in its own transaction. The session end signal goes out in the account-lifecycle
// transactions that end sessions (withdrawal, synthetic account password, restore replay).
export const AUTH_LIFECYCLE_EXPORTS = [AuthMailOutboxWriter, AccountSessionEndSignal];
