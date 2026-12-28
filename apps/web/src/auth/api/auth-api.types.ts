import type { BrowserSessionResolution } from '@repo/account-contract';

/** A session check's answer; one that could not answer says what the service asked about the next one. */
export type SessionCheckAnswer =
  | Exclude<BrowserSessionResolution, { status: 'unavailable' }>
  | (Extract<BrowserSessionResolution, { status: 'unavailable' }> & {
      readonly asked?: { readonly seconds?: number; readonly limited?: boolean };
    });

export type RequestJsonResult<T> = {
  status: number;
  data: T;
  headers: Headers;
  retryAfterSeconds?: number;
};

export type AuthClientErrorBody = {
  success?: boolean;
  error?: string;
  message?: string;
  retryAfterSeconds?: number;
  code?: string;
};

export type AuthCodeRequestResult = {
  success: boolean;
  error?: string;
  retryAfterSeconds?: number;
  /** The beta allowlist refused the address (`AUTH_SIGNUP_NOT_INVITED`, AU-R158): no code mail was sent. */
  notInvited?: true;
  /** The service refused the address itself: what the address field says. */
  emailError?: string;
};

/** What checking an email code came to. `Answer` is what a right code gives the caller besides the proof. */
export type EmailCodeCheckResult<Answer = never> = {
  success: boolean;
  code?: string;
  retryAfterSeconds?: number;
  /** The code was right and its address cannot be used: what the address field says. */
  emailError?: string;
  answer?: Answer;
};
