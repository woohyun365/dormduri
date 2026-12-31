export const KNU_EMAIL_DOMAIN = '@kangwon.ac.kr';
export const KNU_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@kangwon\.ac\.kr$/;

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_PRINTABLE_ASCII_REGEX = /^[\u0021-\u007e]+$/u;

export const SIGNUP_VERIFICATION_CODE_TTL_SECONDS = 600;
export const RESET_PASSWORD_VERIFICATION_CODE_TTL_SECONDS = 600;
export const CHANGE_PASSWORD_VERIFICATION_CODE_TTL_SECONDS = 600;
export const AUTH_VERIFICATION_GRANT_TTL_SECONDS = 60 * 15;
export const AUTH_VERIFICATION_CODE_MAX_ATTEMPTS = 5;

/** Days a login kept with '로그인 유지' lasts at most (docs/policies/authentication.md AU-R16). */
export const AUTH_KEPT_SESSION_DAYS = 7;

export const LOGIN_FAILURE_LIMIT = 5;
export const LOGIN_LOCKOUT_SECONDS = 60 * 5;

/** How far back an operator sees one member's auth events, and the code requests of one address. */
export const MEMBER_AUTH_EVENT_DAYS = 30;
export const CODE_MAIL_REQUEST_DAYS = 7;
