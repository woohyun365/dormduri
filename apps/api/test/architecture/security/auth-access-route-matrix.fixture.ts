import { RequestMethod } from '@nestjs/common';
import { AuthController } from '#user/auth/auth.controller.js';
import { AuthJourneyController } from '#user/auth/journey/auth-journey.controller.js';
import { AuthRealtimeTicketController } from '#user/auth/realtime-tickets/auth-realtime-ticket.controller.js';
import { RealtimeConnectionFailureController } from '#user/auth/realtime-tickets/realtime-connection-failure.controller.js';
import { AuthRecoveryEmailController } from '#user/auth/recovery-email/recovery-email.controller.js';
import { AUTH_CAPABILITIES } from '#platform/security/access/auth-capability.js';
import {
  AUTH_RECONSENT_ALLOWED_METADATA_KEY,
  AUTH_ACCESS_METADATA_KEY,
  AUTH_REQUIRED_CAPABILITIES_METADATA_KEY,
  AUTH_RESTRICTED_ACCOUNT_ALLOWED_METADATA_KEY,
  AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY,
} from '#platform/security/access/auth-access.decorator.js';
import { ChatController } from '#matching/chat/chat.controller.js';
import { BlockController } from '#safety/blocks/block.controller.js';
import { SafetyRecordController } from '#safety/records/safety-record.controller.js';
import { ReportController } from '#safety/reports/report.controller.js';
import { BookmarkController } from '#matching/bookmarks/bookmark.controller.js';
import { EnforcementNoticeController } from '#safety/enforcements/enforcement-notice.controller.js';
import { DormitoriesController } from '#matching/dormitories/dormitories.controller.js';
import { HealthController } from '#platform/health/health.controller.js';
import { MetricsController } from '#platform/observability/metrics/metrics.controller.js';
import { HomeDashboardController } from '#matching/home/home-dashboard.controller.js';
import { LegalConsentController } from '#compliance/legal/legal-consent.controller.js';
import { LegalController } from '#compliance/legal/legal.controller.js';
import { MatchesController } from '#matching/matches/matches.controller.js';
import { NotificationsController } from '#engagement/notifications/notifications.controller.js';
import { EntrySignalController } from '#engagement/product-metrics/signals/entry-signal.controller.js';
import { NoticesController } from '#engagement/notices/notices.controller.js';
import { SupportController } from '#engagement/support/support.controller.js';
import { ProfilesController } from '#matching/public-profiles/profiles.controller.js';
import { RoommateSearchController } from '#matching/roommate-search/roommate-search.controller.js';
import { SeasonsController } from '#matching/seasons/seasons.controller.js';
import {
  CurrentSeasonParticipationController,
  CurrentSeasonProfileController,
  PreviousSeasonProfileController,
  SeasonProfileHistoryController,
} from '#matching/season-participants/current-season-participation.controller.js';
import { AccountDeletionController } from '#user/account-lifecycle/account-deletion/account-deletion.controller.js';
import { WithdrawalRequestController } from '#user/account-lifecycle/withdrawal-request/withdrawal-request.controller.js';
import { RegistrationController } from '#user/account-lifecycle/registration/registration.controller.js';
import { CurrentUserController } from '#user/profiles/current-user/current-user.controller.js';
import { CurrentUserProfileBasicsController } from '#user/profiles/current-user/current-user-profile-basics.controller.js';
import { CurrentUserNicknameCheckController } from '#user/profiles/current-user/current-user-nickname-check.controller.js';

export type AccessMode = 'public' | 'optional' | 'protected';

export interface ExpectedRoute {
  controller: new (...args: never[]) => unknown;
  handler: string;
  method: RequestMethod;
  path: string;
  access: AccessMode;
  capabilities?: readonly string[];
}

export const expectedRoutes: ExpectedRoute[] = [
  {
    controller: AuthController,
    handler: 'sendSignupCode',
    method: RequestMethod.POST,
    path: 'auth/send-signup-code',
    access: 'public',
  },
  {
    controller: AuthController,
    handler: 'sendResetCode',
    method: RequestMethod.POST,
    path: 'auth/send-reset-code',
    access: 'public',
  },
  {
    controller: AuthController,
    handler: 'verifyEmailCode',
    method: RequestMethod.POST,
    path: 'auth/verify-email-code',
    access: 'public',
  },
  {
    controller: AuthController,
    handler: 'verifyResetCode',
    method: RequestMethod.POST,
    path: 'auth/verify-reset-code',
    access: 'public',
  },
  {
    controller: AuthController,
    handler: 'session',
    method: RequestMethod.GET,
    path: 'auth/session',
    access: 'optional',
  },
  {
    controller: RegistrationController,
    handler: 'validateSignupNickname',
    method: RequestMethod.POST,
    path: 'auth/signup/validate-nickname',
    access: 'public',
  },
  {
    controller: RegistrationController,
    handler: 'signup',
    method: RequestMethod.POST,
    path: 'auth/signup',
    access: 'public',
  },
  {
    controller: AuthController,
    handler: 'login',
    method: RequestMethod.POST,
    path: 'auth/login',
    access: 'public',
  },
  {
    controller: AuthController,
    handler: 'resetPassword',
    method: RequestMethod.POST,
    path: 'auth/reset-password',
    access: 'public',
  },
  {
    controller: AuthController,
    handler: 'changePassword',
    method: RequestMethod.POST,
    path: 'auth/change-password',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.AUTH_PASSWORD_CHANGE_SELF],
  },
  {
    controller: AuthController,
    handler: 'sendChangePasswordCode',
    method: RequestMethod.POST,
    path: 'auth/send-change-password-code',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.AUTH_PASSWORD_CHANGE_SELF],
  },
  {
    controller: AuthController,
    handler: 'verifyChangePasswordCode',
    method: RequestMethod.POST,
    path: 'auth/verify-change-password-code',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.AUTH_PASSWORD_CHANGE_SELF],
  },
  {
    controller: AuthController,
    handler: 'changePasswordWithEmailCode',
    method: RequestMethod.POST,
    path: 'auth/change-password/email-code',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.AUTH_PASSWORD_CHANGE_SELF],
  },
  {
    controller: AuthRecoveryEmailController,
    handler: 'getRecoveryEmail',
    method: RequestMethod.GET,
    path: 'auth/recovery-email',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_READ_SELF],
  },
  {
    controller: AuthRecoveryEmailController,
    handler: 'sendRecoveryEmailCode',
    method: RequestMethod.POST,
    path: 'auth/recovery-email/code',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_UPDATE_SELF],
  },
  {
    controller: AuthRecoveryEmailController,
    handler: 'saveRecoveryEmail',
    method: RequestMethod.POST,
    path: 'auth/recovery-email',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_UPDATE_SELF],
  },
  {
    controller: AuthRecoveryEmailController,
    handler: 'deleteRecoveryEmail',
    method: RequestMethod.DELETE,
    path: 'auth/recovery-email',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_UPDATE_SELF],
  },
  {
    controller: AuthRecoveryEmailController,
    handler: 'sendFindEmailCode',
    method: RequestMethod.POST,
    path: 'auth/find-email/code',
    access: 'public',
  },
  {
    controller: AuthRecoveryEmailController,
    handler: 'verifyFindEmail',
    method: RequestMethod.POST,
    path: 'auth/find-email/verify',
    access: 'public',
  },
  {
    controller: AuthController,
    handler: 'renewSession',
    method: RequestMethod.POST,
    path: 'auth/renew-session',
    access: 'public',
  },
  {
    controller: AuthController,
    handler: 'logout',
    method: RequestMethod.POST,
    path: 'auth/logout',
    access: 'optional',
  },
  {
    controller: AuthController,
    handler: 'listSessions',
    method: RequestMethod.GET,
    path: 'auth/sessions',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_READ_SELF],
  },
  {
    controller: AuthController,
    handler: 'revokeOtherSession',
    method: RequestMethod.DELETE,
    path: 'auth/sessions/:sessionId',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.AUTH_SESSION_REVOKE_SELF],
  },
  {
    controller: AuthController,
    handler: 'revokeOtherDevices',
    method: RequestMethod.POST,
    path: 'auth/sessions/revoke-others',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.AUTH_SESSION_REVOKE_SELF],
  },
  {
    controller: AuthJourneyController,
    handler: 'recordSignal',
    method: RequestMethod.POST,
    path: 'auth/journey/signal',
    access: 'public',
  },
  {
    controller: CurrentUserController,
    handler: 'getCurrentUser',
    method: RequestMethod.GET,
    path: 'api/users/me',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_READ_SELF],
  },
  {
    controller: CurrentUserController,
    handler: 'updateCurrentUser',
    method: RequestMethod.PATCH,
    path: 'api/users/me',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_UPDATE_SELF],
  },
  {
    controller: CurrentUserController,
    handler: 'dismissCurrentUserOnboardingNotice',
    method: RequestMethod.PATCH,
    path: 'api/users/me/onboarding',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_UPDATE_SELF],
  },
  {
    controller: CurrentUserNicknameCheckController,
    handler: 'checkCurrentUserNickname',
    method: RequestMethod.POST,
    path: 'api/users/me/nickname/check',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_UPDATE_SELF],
  },
  {
    controller: CurrentUserProfileBasicsController,
    handler: 'readProfileBasicsEditState',
    method: RequestMethod.GET,
    path: 'api/users/me/profile-basics',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_READ_SELF],
  },
  {
    controller: CurrentUserProfileBasicsController,
    handler: 'correctProfileBasics',
    method: RequestMethod.PATCH,
    path: 'api/users/me/profile-basics',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_UPDATE_SELF],
  },
  {
    controller: AccountDeletionController,
    handler: 'readAccountDeletionForm',
    method: RequestMethod.GET,
    path: 'api/users/me/delete',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_READ_SELF],
  },
  {
    controller: AccountDeletionController,
    handler: 'requestAccountDeletion',
    method: RequestMethod.POST,
    path: 'api/users/me/delete',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_UPDATE_SELF],
  },
  {
    controller: WithdrawalRequestController,
    handler: 'requestWithdrawal',
    method: RequestMethod.POST,
    path: 'api/users/me/withdrawal-request',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_UPDATE_SELF],
  },
  {
    controller: WithdrawalRequestController,
    handler: 'cancelWithdrawalRequest',
    method: RequestMethod.POST,
    path: 'api/users/me/withdrawal-request/cancel',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_UPDATE_SELF],
  },
  {
    controller: EntrySignalController,
    handler: 'signal',
    method: RequestMethod.POST,
    path: 'api/entry/signals',
    access: 'public',
  },
  {
    controller: HealthController,
    handler: 'getLiveness',
    method: RequestMethod.GET,
    path: 'health',
    access: 'public',
  },
  {
    controller: HealthController,
    handler: 'getLive',
    method: RequestMethod.GET,
    path: 'health/live',
    access: 'public',
  },
  {
    controller: HealthController,
    handler: 'getReadiness',
    method: RequestMethod.GET,
    path: 'health/ready',
    access: 'public',
  },
  {
    controller: MetricsController,
    handler: 'scrape',
    method: RequestMethod.GET,
    path: 'internal/metrics',
    access: 'public',
  },
  {
    controller: HomeDashboardController,
    handler: 'getDashboard',
    method: RequestMethod.GET,
    path: 'api/home/dashboard',
    access: 'protected',
    capabilities: [AUTH_CAPABILITIES.USER_READ_SELF],
  },
  {
    controller: SeasonsController,
    handler: 'getCurrentSeason',
    method: RequestMethod.GET,
    path: 'api/seasons/current',
    access: 'public',
  },
  {
    controller: DormitoriesController,
    handler: 'getDormitories',
    method: RequestMethod.GET,
    path: 'api/dormitories',
    access: 'public',
  },
  {
    controller: DormitoriesController,
    handler: 'getDormitoryById',
    method: RequestMethod.GET,
    path: 'api/dormitories/:id',
    access: 'public',
  },
  {
    controller: CurrentSeasonProfileController,
    handler: 'getCurrentSeasonProfile',
    method: RequestMethod.GET,
    path: 'api/seasons/current/profile',
    access: 'protected',
  },
  {
    controller: CurrentSeasonProfileController,
    handler: 'createOrUpdateSeasonProfileDraft',
    method: RequestMethod.PUT,
    path: 'api/seasons/current/profile',
    access: 'protected',
  },
  {
    controller: PreviousSeasonProfileController,
    handler: 'getPreviousSeasonProfile',
    method: RequestMethod.GET,
    path: 'api/seasons/previous/profile',
    access: 'protected',
  },
  {
    controller: SeasonProfileHistoryController,
    handler: 'getSeasonProfileHistory',
    method: RequestMethod.GET,
    path: 'api/seasons/:seasonId/profile/me',
    access: 'protected',
  },
  {
    controller: CurrentSeasonParticipationController,
    handler: 'listSelectableDormitories',
    method: RequestMethod.GET,
    path: 'api/seasons/current/participation/selectable-dormitories',
    access: 'protected',
  },
  {
    controller: CurrentSeasonParticipationController,
    handler: 'createOrUpdateDormitorySelection',
    method: RequestMethod.POST,
    path: 'api/seasons/current/participation/dormitory-selection',
    access: 'protected',
  },
  {
    controller: CurrentSeasonParticipationController,
    handler: 'finalizeSeasonRegistration',
    method: RequestMethod.POST,
    path: 'api/seasons/current/participation/registration',
    access: 'protected',
  },
  {
    controller: CurrentSeasonParticipationController,
    handler: 'deregister',
    method: RequestMethod.POST,
    path: 'api/seasons/current/participation/deregister',
    access: 'protected',
  },
  {
    controller: RoommateSearchController,
    handler: 'getManifest',
    method: RequestMethod.GET,
    path: 'api/roommate-search/manifest',
    access: 'protected',
  },
  {
    controller: RoommateSearchController,
    handler: 'search',
    method: RequestMethod.GET,
    path: 'api/roommate-search',
    access: 'protected',
  },
  {
    controller: ProfilesController,
    handler: 'getProfileByUserId',
    method: RequestMethod.GET,
    path: 'api/profiles/:userId',
    access: 'protected',
  },
  {
    controller: MatchesController,
    handler: 'getOverview',
    method: RequestMethod.GET,
    path: 'api/matches/overview',
    access: 'protected',
  },
  {
    controller: MatchesController,
    handler: 'getRequests',
    method: RequestMethod.GET,
    path: 'api/matches/requests',
    access: 'protected',
  },
  {
    controller: MatchesController,
    handler: 'createRequest',
    method: RequestMethod.POST,
    path: 'api/matches/requests',
    access: 'protected',
  },
  {
    controller: MatchesController,
    handler: 'acceptRequest',
    method: RequestMethod.POST,
    path: 'api/matches/requests/:id/accept',
    access: 'protected',
  },
  {
    controller: MatchesController,
    handler: 'rejectRequest',
    method: RequestMethod.POST,
    path: 'api/matches/requests/:id/reject',
    access: 'protected',
  },
  {
    controller: MatchesController,
    handler: 'cancelRequest',
    method: RequestMethod.POST,
    path: 'api/matches/requests/:id/cancel',
    access: 'protected',
  },
  {
    controller: MatchesController,
    handler: 'getActiveMatch',
    method: RequestMethod.GET,
    path: 'api/matches/active',
    access: 'protected',
  },
  {
    controller: MatchesController,
    handler: 'getHistory',
    method: RequestMethod.GET,
    path: 'api/matches/history',
    access: 'protected',
  },
  {
    controller: MatchesController,
    handler: 'getHistoryCounterpartProfile',
    method: RequestMethod.GET,
    path: 'api/matches/history/entries/:entryId/counterpart-profile',
    access: 'protected',
  },
  {
    controller: MatchesController,
    handler: 'requestUnmatch',
    method: RequestMethod.POST,
    path: 'api/matches/active/:id/unmatch-request',
    access: 'protected',
  },
  {
    controller: MatchesController,
    handler: 'cancelUnmatchRequest',
    method: RequestMethod.POST,
    path: 'api/matches/active/:id/unmatch-request/cancel',
    access: 'protected',
  },
  {
    controller: BookmarkController,
    handler: 'list',
    method: RequestMethod.GET,
    path: 'api/bookmarks',
    access: 'protected',
  },
  {
    controller: BookmarkController,
    handler: 'create',
    method: RequestMethod.POST,
    path: 'api/bookmarks/:targetUserId',
    access: 'protected',
  },
  {
    controller: BookmarkController,
    handler: 'delete',
    method: RequestMethod.DELETE,
    path: 'api/bookmarks/:targetUserId',
    access: 'protected',
  },
  {
    controller: BlockController,
    handler: 'list',
    method: RequestMethod.GET,
    path: 'api/blocks',
    access: 'protected',
  },
  {
    controller: BlockController,
    handler: 'create',
    method: RequestMethod.POST,
    path: 'api/blocks/:targetUserId',
    access: 'protected',
  },
  {
    controller: BlockController,
    handler: 'delete',
    method: RequestMethod.DELETE,
    path: 'api/blocks/:targetUserId',
    access: 'protected',
  },

  {
    controller: ReportController,
    handler: 'listOwn',
    method: RequestMethod.GET,
    path: 'api/reports',
    access: 'protected',
  },
  {
    controller: ReportController,
    handler: 'create',
    method: RequestMethod.POST,
    path: 'api/reports',
    access: 'protected',
  },
  {
    controller: ReportController,
    handler: 'getOwn',
    method: RequestMethod.GET,
    path: 'api/reports/:reportId',
    access: 'protected',
  },
  {
    controller: SafetyRecordController,
    handler: 'getSummary',
    method: RequestMethod.GET,
    path: 'api/records/summary',
    access: 'protected',
  },
  {
    controller: SafetyRecordController,
    handler: 'getYears',
    method: RequestMethod.GET,
    path: 'api/records/years',
    access: 'protected',
  },
  {
    controller: EnforcementNoticeController,
    handler: 'listOwn',
    method: RequestMethod.GET,
    path: 'api/enforcements',
    access: 'protected',
  },
  {
    controller: EnforcementNoticeController,
    handler: 'getOwn',
    method: RequestMethod.GET,
    path: 'api/enforcements/:enforcementNoticeId',
    access: 'protected',
  },

  {
    controller: LegalController,
    handler: 'getActiveBundle',
    method: RequestMethod.GET,
    path: 'api/legal/documents/active-bundle',
    access: 'public',
  },
  {
    controller: LegalController,
    handler: 'getActiveDocument',
    method: RequestMethod.GET,
    path: 'api/legal/documents/:kind/active',
    access: 'public',
  },
  {
    controller: LegalController,
    handler: 'getDocumentPage',
    method: RequestMethod.GET,
    path: 'api/legal/documents/:kind/page',
    access: 'public',
  },
  {
    controller: LegalController,
    handler: 'getVersionComparison',
    method: RequestMethod.GET,
    path: 'api/legal/documents/:kind/versions/:versionKey/comparison',
    access: 'public',
  },
  {
    controller: LegalController,
    handler: 'getRevisionNotices',
    method: RequestMethod.GET,
    path: 'api/legal/revision-notices',
    access: 'public',
  },
  // Reconsent needs a signed-in member: no class-level @Public() (legal-basis LB-R11).
  {
    controller: LegalConsentController,
    handler: 'getPendingConsents',
    method: RequestMethod.GET,
    path: 'api/legal/consents/pending',
    access: 'protected',
  },
  {
    controller: LegalConsentController,
    handler: 'recordConsents',
    method: RequestMethod.POST,
    path: 'api/legal/consents',
    access: 'protected',
  },
  {
    controller: SupportController,
    handler: 'listFaq',
    method: RequestMethod.GET,
    path: 'api/support/faq',
    access: 'public',
  },
  {
    controller: SupportController,
    handler: 'getFaq',
    method: RequestMethod.GET,
    path: 'api/support/faq/:articleId',
    access: 'public',
  },
  {
    controller: SupportController,
    handler: 'createTicket',
    method: RequestMethod.POST,
    path: 'api/support/tickets',
    access: 'protected',
  },
  {
    controller: SupportController,
    handler: 'listOwnTickets',
    method: RequestMethod.GET,
    path: 'api/support/tickets',
    access: 'protected',
  },
  {
    controller: SupportController,
    handler: 'hideOwnTickets',
    method: RequestMethod.POST,
    path: 'api/support/tickets/hide',
    access: 'protected',
  },
  {
    controller: SupportController,
    handler: 'getOwnTicket',
    method: RequestMethod.GET,
    path: 'api/support/tickets/:ticketId',
    access: 'protected',
  },
  {
    controller: SupportController,
    handler: 'appendOwnMessage',
    method: RequestMethod.POST,
    path: 'api/support/tickets/:ticketId/messages',
    access: 'protected',
  },
  {
    controller: SupportController,
    handler: 'setOwnEmailReplies',
    method: RequestMethod.PATCH,
    path: 'api/support/tickets/:ticketId/email-reply-consent',
    access: 'protected',
  },

  {
    controller: NoticesController,
    handler: 'listGlobalNotices',
    method: RequestMethod.GET,
    path: 'api/notices',
    access: 'public',
  },
  {
    controller: NoticesController,
    handler: 'getGlobalNoticeBanner',
    method: RequestMethod.GET,
    path: 'api/notices/banner',
    access: 'public',
  },
  {
    controller: NoticesController,
    handler: 'listGlobalNoticeDismissals',
    method: RequestMethod.GET,
    path: 'api/notices/dismissals',
    access: 'protected',
  },
  {
    controller: NoticesController,
    handler: 'dismissGlobalNotice',
    method: RequestMethod.POST,
    path: 'api/notices/dismissals',
    access: 'protected',
  },
  {
    controller: NoticesController,
    handler: 'getGlobalNotice',
    method: RequestMethod.GET,
    path: 'api/notices/:noticeId',
    access: 'public',
  },
  {
    controller: NotificationsController,
    handler: 'listNotifications',
    method: RequestMethod.GET,
    path: 'api/notifications',
    access: 'protected',
  },
  {
    controller: NotificationsController,
    handler: 'getUnreadCount',
    method: RequestMethod.GET,
    path: 'api/notifications/unread-count',
    access: 'protected',
  },
  {
    controller: NotificationsController,
    handler: 'markManyRead',
    method: RequestMethod.POST,
    path: 'api/notifications/read',
    access: 'protected',
  },
  {
    controller: NotificationsController,
    handler: 'markTargetRead',
    method: RequestMethod.POST,
    path: 'api/notifications/read-target',
    access: 'protected',
  },
  {
    controller: NotificationsController,
    handler: 'markAllRead',
    method: RequestMethod.POST,
    path: 'api/notifications/read-all',
    access: 'protected',
  },
  {
    controller: NotificationsController,
    handler: 'hide',
    method: RequestMethod.POST,
    path: 'api/notifications/hide',
    access: 'protected',
  },
  {
    controller: NotificationsController,
    handler: 'markRead',
    method: RequestMethod.POST,
    path: 'api/notifications/:notificationId/read',
    access: 'protected',
  },
  {
    controller: ChatController,
    handler: 'getThreads',
    method: RequestMethod.GET,
    path: 'api/chat/threads',
    access: 'protected',
  },
  {
    controller: ChatController,
    handler: 'getConversationStats',
    method: RequestMethod.GET,
    path: 'api/chat/conversation-stats',
    access: 'protected',
  },
  {
    controller: ChatController,
    handler: 'getThreadEntry',
    method: RequestMethod.GET,
    path: 'api/chat/threads/with/:targetUserId',
    access: 'protected',
  },
  {
    controller: ChatController,
    handler: 'getThreadDetail',
    method: RequestMethod.GET,
    path: 'api/chat/threads/:threadId',
    access: 'protected',
  },
  {
    controller: ChatController,
    handler: 'replayRealtimeEvents',
    method: RequestMethod.GET,
    path: 'api/chat/realtime/replay',
    access: 'protected',
  },
  {
    controller: AuthRealtimeTicketController,
    handler: 'issueRealtimeTicket',
    method: RequestMethod.POST,
    path: 'api/realtime/tickets',
    access: 'protected',
  },
  {
    controller: RealtimeConnectionFailureController,
    handler: 'recordConnectionFailure',
    method: RequestMethod.POST,
    path: 'api/realtime/connection-failures',
    access: 'public',
  },
  {
    controller: ChatController,
    handler: 'leaveThread',
    method: RequestMethod.POST,
    path: 'api/chat/threads/:threadId/leave',
    access: 'protected',
  },
  {
    controller: ChatController,
    handler: 'updateReadMarker',
    method: RequestMethod.POST,
    path: 'api/chat/threads/:threadId/read-marker',
    access: 'protected',
  },
  {
    controller: ChatController,
    handler: 'sendMessage',
    method: RequestMethod.POST,
    path: 'api/chat/messages',
    access: 'protected',
  },
];

/**
 * The routes a member who owes reconsent still reaches with a session (authentication AU-R156): reading the
 * session, signing out, the reconsent routes and account deletion. Public routes resolve no session and are
 * outside the gate.
 */
export const reconsentAllowedRoutes: readonly string[] = [
  'GET auth/session',
  'POST auth/logout',
  'GET api/legal/consents/pending',
  'POST api/legal/consents',
  'GET api/users/me/delete',
  'POST api/users/me/delete',
];

/**
 * The routes a synthetic account (CD smoke, cron, Owner check; D-ADB10) reaches with a session: reading the session,
 * signing out, changing its password, its own devices, the current user and dismissing its notice, reconsent, the
 * home dashboard, a realtime ticket (D-RT15; the namespace decides whether it connects), the list of its own support
 * tickets (not their content, and no write) and the list of its own enforcement notices (not one notice). Every other
 * session route refuses it, optional routes included. Public routes (season and notice guides among them) resolve no
 * session.
 */
export const syntheticAccountAllowedRoutes: readonly string[] = [
  'GET auth/session',
  'POST auth/logout',
  'POST auth/change-password',
  'GET auth/sessions',
  'DELETE auth/sessions/:sessionId',
  'POST auth/sessions/revoke-others',
  'GET api/users/me',
  'PATCH api/users/me/onboarding',
  'GET api/legal/consents/pending',
  'POST api/legal/consents',
  'GET api/home/dashboard',
  'POST api/realtime/tickets',
  'GET api/support/tickets',
  'GET api/notifications',
  'GET api/notifications/unread-count',
  'GET api/enforcements',
];

/**
 * The routes a suspended or banned member reaches with a session (authentication AU-R164): reading the session, signing
 * out, their own enforcement notices, their own support tickets and the request to withdraw. Every other session route
 * refuses that member, so a new route stays closed until it is marked and listed here.
 */
export const restrictedAccountAllowedRoutes: readonly string[] = [
  'GET auth/session',
  'POST auth/logout',
  'GET api/enforcements',
  'GET api/enforcements/:enforcementNoticeId',
  'POST api/support/tickets',
  'GET api/support/tickets',
  'GET api/support/tickets/:ticketId',
  'POST api/support/tickets/:ticketId/messages',
  'PATCH api/support/tickets/:ticketId/email-reply-consent',
  'POST api/users/me/withdrawal-request',
  'POST api/users/me/withdrawal-request/cancel',
];

export {
  AuthController,
  AUTH_ACCESS_METADATA_KEY,
  AUTH_RECONSENT_ALLOWED_METADATA_KEY,
  AUTH_REQUIRED_CAPABILITIES_METADATA_KEY,
  AUTH_RESTRICTED_ACCOUNT_ALLOWED_METADATA_KEY,
  AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY,
};
