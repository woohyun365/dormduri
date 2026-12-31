import type { AuthSecurityEventType } from '../../auth/security-events/auth-security-event.types.js';

/**
 * Which authentication events say that the member used the service. A login that is kept without the password refreshes
 * its session, so a member who only opens the app counts too. A new event type has to be judged here before it compiles.
 */
const SAYS_MEMBER_WAS_HERE: Record<AuthSecurityEventType, boolean> = {
  ACCOUNT_SIGNUP_SUCCEEDED: true,
  LOGIN_SUCCESS: true,
  SESSION_REFRESH_SUCCESS: true,
  LOGIN_FAILURE: false,
  LOGIN_LOCKOUT: false,
  VERIFICATION_CODE_REQUESTED: false,
  VERIFICATION_CODE_VERIFY_SUCCESS: false,
  VERIFICATION_CODE_VERIFY_FAILURE: false,
  PASSWORD_RESET_SUCCEEDED: false,
  CHANGE_PASSWORD_SUCCEEDED: false,
  SESSION_REVOKED: false,
  SESSION_REVOKE_ALL: false,
  SESSION_TOKEN_REUSE_DETECTED: false,
  OPAQUE_TRANSPORT_REJECTED: false,
  MAIL_SEND_SUCCESS: false,
  MAIL_SEND_FAILURE: false,
};

export const MEMBER_ACTIVITY_EVENT_TYPES: readonly string[] = Object.entries(SAYS_MEMBER_WAS_HERE)
  .filter(([, saysSo]) => saysSo)
  .map(([type]) => type);
