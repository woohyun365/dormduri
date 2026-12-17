import { SesCredentialsFileError } from './ses-credentials-file.js';

export type SesEmailErrorCategory =
  'CONFIG_INVALID' | 'ACCESS_DENIED' | 'MESSAGE_REJECTED' | 'THROTTLED' | 'TRANSIENT' | 'UNKNOWN';

// What the provider said, kept for diagnosis next to the bounded category (AU-R38, PRS-R21): the error name (code
// shape only), the HTTP status and a hint chosen from a fixed list by the error name and message. No provider text is
// kept. null when the error is our own (a config error raised before any SES call).
export interface SesProviderErrorDetail {
  readonly name: string;
  readonly httpStatus: number | null;
  readonly hint: SesProviderErrorHint;
}

export class SesEmailSenderError extends Error {
  readonly providerErrorCategory: SesEmailErrorCategory;
  readonly providerError: SesProviderErrorDetail | null;

  constructor(
    category: SesEmailErrorCategory,
    message?: string,
    cause?: unknown,
    providerError: SesProviderErrorDetail | null = null,
  ) {
    super(message ?? `SES email send failed: ${category}`, { cause });
    this.name = 'SesEmailSenderError';
    this.providerErrorCategory = category;
    this.providerError = providerError;
  }
}

export function isEmailProviderCategorizedError(
  error: unknown,
): error is { providerErrorCategory: string } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'providerErrorCategory' in error &&
    typeof (error as { providerErrorCategory?: unknown }).providerErrorCategory === 'string'
  );
}

export function mapSesEmailErrorCategory(error: unknown): SesEmailErrorCategory {
  const name = readErrorName(error);

  switch (name) {
    case 'AccessDeniedException':
    case 'CredentialsProviderError':
    case 'SesCredentialsFileError':
    case 'ExpiredTokenException':
    case 'InvalidAccessKeyId':
    case 'InvalidClientTokenId':
    case 'SignatureDoesNotMatch':
    case 'UnrecognizedClientException':
      return 'ACCESS_DENIED';
    case 'BadRequestException':
    case 'NotFoundException':
      return 'CONFIG_INVALID';
    case 'AccountSuspendedException':
    case 'MailFromDomainNotVerifiedException':
    case 'MessageRejected':
    case 'SendingPausedException':
      return 'MESSAGE_REJECTED';
    case 'LimitExceededException':
    case 'ThrottlingException':
    case 'TooManyRequestsException':
      return 'THROTTLED';
    case 'AbortError':
    case 'InternalFailure':
    case 'InternalServerException':
    case 'NetworkingError':
    case 'RequestTimeout':
    case 'ServiceUnavailableException':
    case 'TimeoutError':
      return 'TRANSIENT';
    default:
      return 'UNKNOWN';
  }
}

export function toSesEmailSenderError(error: unknown): SesEmailSenderError {
  if (error instanceof SesEmailSenderError) {
    return error;
  }

  const category = mapSesEmailErrorCategory(error);
  return new SesEmailSenderError(
    category,
    `SES email send failed: ${category}`,
    error,
    describeSesProviderError(error),
  );
}

export function describeSesProviderError(error: unknown): SesProviderErrorDetail {
  const rawName = readErrorName(error);
  return {
    name: ERROR_NAME_SHAPE.test(rawName) ? rawName : 'Other',
    httpStatus: readHttpStatus(error),
    hint: sesProviderErrorHint(error, rawName),
  };
}

// One log line of provider detail (dispatcher log, preflight output). Every value is bounded: a code-shaped name, a
// number and a hint from SES_PROVIDER_ERROR_HINTS.
export function formatSesProviderErrorFields(detail: SesProviderErrorDetail | null): string {
  if (!detail) {
    return 'providerError=none';
  }
  const status = detail.httpStatus === null ? 'none' : String(detail.httpStatus);
  return `providerError=${detail.name} httpStatus=${status} hint=${detail.hint}`;
}

const ERROR_NAME_SHAPE = /^[A-Za-z][A-Za-z0-9]{0,63}$/u;

export const SES_PROVIDER_ERROR_HINTS = [
  'credentials-file-missing',
  'credentials-file-unreadable',
  'credentials-file-malformed',
  'credentials-file-expired',
  'credentials-missing',
  'credentials-expired',
  'invalid-credentials',
  'signature-mismatch',
  'not-authorized',
  'configuration-set-missing',
  'identity-not-verified',
  'not-found',
  'bad-request',
  'sending-paused',
  'quota',
  'timeout',
  'other',
] as const;

export type SesProviderErrorHint = (typeof SES_PROVIDER_ERROR_HINTS)[number];

// The hint reads the error name first and the message only through fixed patterns; the message itself never leaves
// this function.
export function sesProviderErrorHint(
  error: unknown,
  name = readErrorName(error),
): SesProviderErrorHint {
  if (error instanceof SesCredentialsFileError) {
    return `credentials-file-${error.reason}`;
  }
  const message = error instanceof Error ? error.message : '';
  switch (name) {
    case 'CredentialsProviderError':
      return 'credentials-missing';
    case 'ExpiredTokenException':
      return 'credentials-expired';
    case 'InvalidAccessKeyId':
    case 'InvalidClientTokenId':
    case 'UnrecognizedClientException':
      return 'invalid-credentials';
    case 'SignatureDoesNotMatch':
      return 'signature-mismatch';
    case 'AccessDeniedException':
      return 'not-authorized';
    case 'MailFromDomainNotVerifiedException':
      return 'identity-not-verified';
    case 'AccountSuspendedException':
    case 'SendingPausedException':
      return 'sending-paused';
    case 'LimitExceededException':
    case 'ThrottlingException':
    case 'TooManyRequestsException':
      return 'quota';
    case 'AbortError':
    case 'RequestTimeout':
    case 'TimeoutError':
      return 'timeout';
    default:
      break;
  }
  if (/configuration set/iu.test(message) && /does not exist|not found/iu.test(message)) {
    return 'configuration-set-missing';
  }
  if (/not verified/iu.test(message)) {
    return 'identity-not-verified';
  }
  if (/security token|token included in the request is invalid/iu.test(message)) {
    return /expired/iu.test(message) ? 'credentials-expired' : 'invalid-credentials';
  }
  if (/not authorized/iu.test(message)) {
    return 'not-authorized';
  }
  if (name === 'NotFoundException') {
    return 'not-found';
  }
  if (name === 'BadRequestException' || name === 'MessageRejected') {
    return 'bad-request';
  }
  return 'other';
}

function readHttpStatus(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('$metadata' in error)) {
    return null;
  }
  const status = (error as { $metadata?: { httpStatusCode?: unknown } }).$metadata?.httpStatusCode;
  return typeof status === 'number' && Number.isInteger(status) ? status : null;
}

function readErrorName(error: unknown) {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string' && name.trim().length > 0) {
      return name.trim();
    }
  }

  return 'UNKNOWN';
}
