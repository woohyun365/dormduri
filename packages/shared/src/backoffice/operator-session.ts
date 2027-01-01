/**
 * The limits of an operator's session and of the one-time codes an owner hands out (docs/policies/operator-access.md). The
 * API enforces them and the screens name them.
 */

/** OA-R3: a session without a request ends after this long. */
export const OPERATOR_SESSION_IDLE_MINUTES = 15;
/** OA-R3: a session ends this long after the login, whatever is done in it. */
export const OPERATOR_SESSION_MAX_HOURS = 8;
/** OA-R10: an invitation or bootstrap code is used once within this long. */
export const OPERATOR_INVITATION_MINUTES = 15;
/** OA-R13, OA-R14: a password reset code is used once within this long. */
export const OPERATOR_PASSWORD_RESET_MINUTES = 15;
