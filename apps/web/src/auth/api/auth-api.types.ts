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
};
