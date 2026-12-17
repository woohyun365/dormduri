export type SesEmailErrorCategory =
  'CONFIG_INVALID' | 'ACCESS_DENIED' | 'MESSAGE_REJECTED' | 'THROTTLED' | 'TRANSIENT' | 'UNKNOWN';

// What the provider said, kept for diagnosis next to the bounded category: the error name, the HTTP status and a
// summary of its message with addresses, ARNs, ids and long numbers removed (sanitizeSesProviderSummary). null when
// the error is our own (a config error raised before any SES call).
export interface SesProviderErrorDetail {
  readonly name: string;
  readonly httpStatus: number | null;
  readonly summary: string | null;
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
  return {
    name: readErrorName(error),
    httpStatus: readHttpStatus(error),
    summary:
      error instanceof Error && error.message.trim().length > 0
        ? sanitizeSesProviderSummary(error.message)
        : null,
  };
}

// One log line of provider detail (dispatcher log, preflight output). The summary is quoted so its spaces stay in
// one field.
export function formatSesProviderErrorFields(detail: SesProviderErrorDetail | null): string {
  if (!detail) {
    return 'providerError=none';
  }
  const status = detail.httpStatus === null ? 'none' : String(detail.httpStatus);
  const summary = detail.summary === null ? '' : ` summary="${detail.summary}"`;
  return `providerError=${detail.name} httpStatus=${status}${summary}`;
}

const SUMMARY_MAX_LENGTH = 200;
// Order matters: an ARN holds an account number and an address holds dots, so the wider shapes go first.
const SUMMARY_REDACTIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, '<email>'],
  [/arn:[^\s"'<>,;()]+/giu, '<arn>'],
  [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu, '<id>'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/gu, '<ip>'],
  [/\b(?:AKIA|ASIA|AROA|AIDA|ANPA)[A-Z0-9]{12,}\b/gu, '<key-id>'],
  [/\d{6,}/gu, '<number>'],
];

export function sanitizeSesProviderSummary(message: string): string | null {
  let summary = message.replace(/\p{Cc}+/gu, ' ');
  for (const [pattern, replacement] of SUMMARY_REDACTIONS) {
    summary = summary.replace(pattern, replacement);
  }
  summary = summary.replaceAll('"', "'").replace(/\s+/gu, ' ').trim();
  if (summary.length === 0) {
    return null;
  }
  return summary.length > SUMMARY_MAX_LENGTH
    ? `${summary.slice(0, SUMMARY_MAX_LENGTH - 1)}…`
    : summary;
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
