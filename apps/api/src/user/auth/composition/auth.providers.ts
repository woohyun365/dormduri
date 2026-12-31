import type { Provider } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import emailConfig from '#platform/mail/email.config.js';
import { AccountRequestThrottlerGuard } from '../access/account-request-throttler.guard.js';
import { AuthenticatedUserGuard } from '../access/authenticated-user.guard.js';
import {
  EMAIL_SENDER,
  EMAIL_SENDER_DELEGATE,
  type EmailSender,
} from '../adapters/email/email-sender.interface.js';
import { selectEmailSenderDelegate } from '../adapters/email/email-sender.provider.js';
import { MonitoredEmailSenderService } from '../adapters/email/monitored-email-sender.service.js';
import { SesEmailSenderService } from '../adapters/email/ses-email-sender.service.js';
import { StubEmailSenderService } from '../adapters/email/stub-email-sender.service.js';
import { AuthActorContextResolver } from '../application/auth-actor-context.resolver.js';
import { AuthAddressRecordEraser } from '../application/auth-address-record-eraser.service.js';
import { AuthPasswordHasher } from '../application/auth-password-hasher.service.js';
import { AuthPasswordVerifier } from '../application/auth-password-verifier.service.js';
import { AuthService } from '../application/auth.service.js';
import { AuthCredentialUseCases } from '../credentials/auth-credential-use-cases.service.js';
import { AuthCredentialMetricsService } from '../credentials/auth-credential-metrics.service.js';
import { AuthPasswordHashPolicy } from '../credentials/password-hashing/auth-password-hash.adapter.js';
import { AuthPasswordHashMetricsService } from '../credentials/password-hashing/auth-password-hash-metrics.service.js';
import { PasswordHashAdmissionService } from '../credentials/password-hashing/password-hash-admission.service.js';
import { AuthPasswordPolicyService } from '../credentials/password-policy/auth-password-policy.service.js';
import { AccountPasswordAdmission } from '../credentials/account-password-admission.service.js';
import { ChangePasswordAdmissionService } from '../credentials/change-password-admission.service.js';
import { AuthLoginMetricsService } from '../login-attempts/auth-login-metrics.service.js';
import { AuthLoginThrottlerGuard } from '../login-attempts/network-throttle/auth-login-throttler.guard.js';
import { AuthLoginAttemptService } from '../login-attempts/account-lock/auth-login-attempt.service.js';
import { ClearLoginFailuresCommand } from '../login-attempts/account-lock/clear-login-failures.command.js';
import { GetActiveLoginLockQuery } from '../login-attempts/account-lock/get-active-login-lock.query.js';
import { LoginAttemptRepository } from '../login-attempts/account-lock/login-attempt.repository.js';
import { RecordLoginFailureCommand } from '../login-attempts/account-lock/record-login-failure.command.js';
import { AuthRealtimeTicketRepository } from '../realtime-tickets/auth-realtime-ticket.repository.js';
import { AuthRealtimeTicketService } from '../realtime-tickets/auth-realtime-ticket.service.js';
import { REALTIME_TICKET_CONSUMER_PORT } from '#platform/realtime/connection/realtime-ticket-consumer.port.js';
import { AuthSecurityEventRepository } from '../security-events/auth-security-event.repository.js';
import { AuthSecurityEventService } from '../security-events/auth-security-event.service.js';
import { AccountSessionEndSignal } from '../sessions/account-session-end-signal.js';
import { AuthSessionRepository } from '../sessions/auth-session.repository.js';
import { AuthSessionMetricsService } from '../sessions/auth-session-metrics.service.js';
import { AuthSessionUseCases } from '../sessions/auth-session-use-cases.service.js';
import { AuthSessionService } from '../sessions/auth-session.service.js';
import { CurrentSessionQuery } from '../sessions/current-session.query.js';
import { IssueSessionCommand } from '../sessions/issue-session.command.js';
import { LogoutSessionCommand } from '../sessions/logout-session.command.js';
import { RenewSessionCommand } from '../sessions/renew-session.command.js';
import { RevokeSessionsCommand } from '../sessions/revoke-sessions.command.js';
import { SessionReconsentRegistration } from '../sessions/session-reconsent.registration.js';
import { ListSessionsQuery } from '../sessions/list-sessions.query.js';
import { RevokeOtherSessionCommand } from '../sessions/revoke-other-session.command.js';
import { RevokeOtherDevicesCommand } from '../sessions/revoke-other-devices.command.js';
import { RealtimeConnectionStandingQuery } from '../sessions/realtime-connection-standing.query.js';
import { REALTIME_CONNECTION_STANDING_PORT } from '#platform/realtime/lifetime/realtime-connection-standing.port.js';
import { AuthVerificationEligibilityQuery } from '../verification/auth-verification-eligibility.query.js';
import { AuthVerificationUseCases } from '../verification/auth-verification-use-cases.service.js';
import { AuthVerificationService } from '../verification/auth-verification.service.js';
import { AuthVerificationMetricsService } from '../verification/auth-verification-metrics.service.js';
import { AuthVerificationRequestRepository } from '../verification/request/auth-verification-request.repository.js';
import { AuthVerificationChallengeRepository } from '../verification/challenge/auth-verification-challenge.repository.js';
import { AuthVerificationGrantRepository } from '../verification/grant/auth-verification-grant.repository.js';
import { AuthMailDispatcherService } from '../mail/auth-mail-dispatcher.service.js';
import { AuthMailMetricsService } from '../mail/auth-mail-metrics.service.js';
import { AuthMailEnvelopeReader } from '../mail/auth-mail-envelope-reader.service.js';
import { AuthMailEnvelopeWriter } from '../mail/auth-mail-envelope-writer.service.js';
import { AuthMailOutboxWriter } from '../mail/auth-mail-outbox-writer.service.js';
import { AuthMailOutboxRepository } from '../mail/auth-mail-outbox.repository.js';
import { AuthJourneyMetricsService } from '../observability/auth-journey-metrics.service.js';
import { AuthRecoveryEmailUseCases } from '../recovery-email/recovery-email.use-cases.js';

export const AUTH_APPLICATION_PROVIDERS: Provider[] = [
  AuthService,
  AuthActorContextResolver,
  AuthPasswordVerifier,
  AuthPasswordHasher,
  AuthAddressRecordEraser,
];

export const AUTH_VERIFICATION_PROVIDERS: Provider[] = [
  AuthVerificationUseCases,
  AuthVerificationService,
  AuthVerificationMetricsService,
  AuthVerificationEligibilityQuery,
  AuthVerificationRequestRepository,
  AuthVerificationChallengeRepository,
  AuthVerificationGrantRepository,
];

export const AUTH_RECOVERY_EMAIL_PROVIDERS: Provider[] = [AuthRecoveryEmailUseCases];

export const AUTH_SESSION_PROVIDERS: Provider[] = [
  AuthSessionUseCases,
  AuthSessionService,
  AuthSessionMetricsService,
  AuthSessionRepository,
  AccountSessionEndSignal,
  CurrentSessionQuery,
  IssueSessionCommand,
  RenewSessionCommand,
  RevokeSessionsCommand,
  LogoutSessionCommand,
  ListSessionsQuery,
  RevokeOtherSessionCommand,
  RevokeOtherDevicesCommand,
  SessionReconsentRegistration,
];

export const AUTH_CREDENTIAL_PROVIDERS: Provider[] = [
  AuthCredentialUseCases,
  AuthCredentialMetricsService,
  AuthPasswordHashPolicy,
  AuthPasswordHashMetricsService,
  AuthPasswordPolicyService,
  PasswordHashAdmissionService,
  AccountPasswordAdmission,
  ChangePasswordAdmissionService,
];

export const AUTH_LOGIN_ATTEMPT_PROVIDERS: Provider[] = [
  AuthLoginAttemptService,
  AuthLoginMetricsService,
  LoginAttemptRepository,
  GetActiveLoginLockQuery,
  RecordLoginFailureCommand,
  ClearLoginFailuresCommand,
];

export const AUTH_SECURITY_EVENT_PROVIDERS: Provider[] = [
  AuthSecurityEventService,
  AuthSecurityEventRepository,
];

export const AUTH_EMAIL_ADAPTER_PROVIDERS: Provider[] = [
  AuthMailMetricsService,
  AuthMailEnvelopeWriter,
  AuthMailEnvelopeReader,
  AuthMailOutboxRepository,
  AuthMailOutboxWriter,
  AuthMailDispatcherService,
  StubEmailSenderService,
  SesEmailSenderService,
  {
    provide: EMAIL_SENDER_DELEGATE,
    inject: [emailConfig.KEY, StubEmailSenderService, SesEmailSenderService],
    useFactory: (
      settings: ConfigType<typeof emailConfig>,
      stub: StubEmailSenderService,
      ses: SesEmailSenderService,
    ): EmailSender => selectEmailSenderDelegate(settings, { stub, ses }),
  },
  MonitoredEmailSenderService,
  {
    provide: EMAIL_SENDER,
    useExisting: MonitoredEmailSenderService,
  },
];

// The product journey counter (D-PO7): the signal route and the signup, login and password change use cases.
export const AUTH_JOURNEY_PROVIDERS: Provider[] = [AuthJourneyMetricsService];

// The realtime connection ticket (D-RT3): auth owns its table and binds the platform consumer port for every namespace.
export const AUTH_REALTIME_TICKET_PROVIDERS: Provider[] = [
  AuthRealtimeTicketRepository,
  AuthRealtimeTicketService,
  {
    provide: REALTIME_TICKET_CONSUMER_PORT,
    useExisting: AuthRealtimeTicketService,
  },
];

// The judgment that closes open realtime connections (AU-R163): auth owns sessions and binds the platform port.
export const AUTH_REALTIME_CONNECTION_PROVIDERS: Provider[] = [
  RealtimeConnectionStandingQuery,
  {
    provide: REALTIME_CONNECTION_STANDING_PORT,
    useExisting: RealtimeConnectionStandingQuery,
  },
];

export const AUTH_ACCESS_PROVIDERS: Provider[] = [
  AuthenticatedUserGuard,
  {
    provide: APP_GUARD,
    useClass: AuthLoginThrottlerGuard,
  },
  {
    provide: APP_GUARD,
    useClass: AuthenticatedUserGuard,
  },
  // Last: it counts by the account the guard above confirmed.
  {
    provide: APP_GUARD,
    useClass: AccountRequestThrottlerGuard,
  },
];

export const AUTH_PROVIDERS: Provider[] = [
  ...AUTH_APPLICATION_PROVIDERS,
  ...AUTH_VERIFICATION_PROVIDERS,
  ...AUTH_RECOVERY_EMAIL_PROVIDERS,
  ...AUTH_SESSION_PROVIDERS,
  ...AUTH_CREDENTIAL_PROVIDERS,
  ...AUTH_LOGIN_ATTEMPT_PROVIDERS,
  ...AUTH_SECURITY_EVENT_PROVIDERS,
  ...AUTH_EMAIL_ADAPTER_PROVIDERS,
  ...AUTH_JOURNEY_PROVIDERS,
  ...AUTH_REALTIME_TICKET_PROVIDERS,
  ...AUTH_REALTIME_CONNECTION_PROVIDERS,
  ...AUTH_ACCESS_PROVIDERS,
];
