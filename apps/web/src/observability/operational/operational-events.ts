export const OPERATIONAL_EVENT_SCHEMA_VERSION = 1 as const;

export const OPERATIONAL_ROUTE_GROUPS = [
  'landing',
  'login',
  'signup',
  'password_reset',
  'main_home',
  'main_roommate',
  'main_matching',
  'main_chat',
  'other',
] as const;

export const OPERATIONAL_DEVICE_CLASSES = ['mobile', 'tablet', 'desktop'] as const;
export const OPERATIONAL_ENVIRONMENTS = ['local', 'preview', 'production'] as const;

export type OperationalRouteGroup = (typeof OPERATIONAL_ROUTE_GROUPS)[number];
export type OperationalDeviceClass = (typeof OPERATIONAL_DEVICE_CLASSES)[number];
export type OperationalEnvironment = (typeof OPERATIONAL_ENVIRONMENTS)[number];

export type OperationalEventEnvelope = Readonly<{
  schemaVersion: typeof OPERATIONAL_EVENT_SCHEMA_VERSION;
  occurredAt: string;
  environment: OperationalEnvironment;
  release: string;
  routeGroup: OperationalRouteGroup;
  deviceClass: OperationalDeviceClass;
}>;

export type WebRuntimeErrorEvent = OperationalEventEnvelope &
  Readonly<{
    eventName: 'web_runtime_error';
    source: 'route_boundary' | 'global_boundary' | 'window_error' | 'unhandled_rejection';
    severity: 'fatal' | 'error';
    errorType: string;
    fingerprint: string;
    digestPresent: boolean;
    handled: boolean;
    recoveryAction: 'retry' | 'reload' | 'navigate_home' | 'none';
    recoveryOutcome: 'succeeded' | 'failed' | 'abandoned' | 'unknown';
  }>;

export type WebBffRequestCompletedEvent = OperationalEventEnvelope &
  Readonly<{
    eventName: 'web_bff_request_completed';
    operation: string;
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    outcome:
      | 'success'
      | 'client_error'
      | 'upstream_error'
      | 'timeout'
      | 'network'
      | 'aborted'
      | 'invalid_response'
      | 'invalid_config';
    statusClass: '2xx' | '4xx' | '5xx' | 'none';
    durationMs: number;
    authenticated: boolean;
    requestCorrelationPresent: boolean;
    requestId?: string;
    /** The Sentry trace of the request, in the server log only; missing while Sentry is off. */
    traceId?: string;
  }>;

export type WebVitalMeasuredEvent = OperationalEventEnvelope &
  Readonly<{
    eventName: 'web_vital_measured';
    metric: 'LCP' | 'INP' | 'CLS' | 'TTFB' | 'FCP';
    value: number;
    delta?: number;
    rating?: string;
    navigationType?: string;
    metricId: string;
    attributionKeys: readonly string[];
  }>;

/**
 * A legal reading answered from the Web's last success file, or a response the Web could not keep. It names
 * the request only: the endpoint, the document kind and the version key, never the text or the reader.
 */
export type WebLegalLastSuccessEvent = OperationalEventEnvelope &
  Readonly<{
    eventName: 'web_legal_last_success';
    action: 'served' | 'write_failed';
    endpoint: 'page' | 'comparison' | 'revision-notices';
    /** A legal document kind, or `all` for the revision notices of every kind. */
    documentKind: string;
    /** `current`, a `YYYY-MM-DD` version key, or `all` for the revision notices. */
    versionKey: string;
    /** When the served response was read from the API (served only). */
    checkedAt?: string;
    /** Why the response could not be kept (write_failed only): a file system code, never the error message. */
    errorCode?: WebLegalLastSuccessWriteErrorCode;
  }>;

/** File system codes that tell the volume problems apart (permission, space, read-only, missing directory). */
export const LEGAL_LAST_SUCCESS_WRITE_ERROR_CODES = [
  'EACCES',
  'EPERM',
  'ENOSPC',
  'EDQUOT',
  'EROFS',
  'ENOENT',
  'ENOTDIR',
  'OTHER',
] as const;
export type WebLegalLastSuccessWriteErrorCode =
  (typeof LEGAL_LAST_SUCCESS_WRITE_ERROR_CODES)[number];

export type OperationalEvent =
  | WebRuntimeErrorEvent
  | WebBffRequestCompletedEvent
  | WebVitalMeasuredEvent
  | WebLegalLastSuccessEvent;

/** Events the Web server writes as `web_operational` log lines. */
export type ServerOperationalEvent = WebBffRequestCompletedEvent | WebLegalLastSuccessEvent;

export const OPERATIONAL_EVENT_NAMES = [
  'web_runtime_error',
  'web_bff_request_completed',
  'web_vital_measured',
  'web_legal_last_success',
] as const satisfies readonly OperationalEvent['eventName'][];

export const OPERATIONAL_FORBIDDEN_KEY_PARTS = [
  'email',
  'nickname',
  'password',
  'verificationcode',
  'proof',
  'grant',
  'token',
  'authorization',
  'cookie',
  'setcookie',
  'ip',
  'forwardedfor',
  'useragent',
  'body',
  'intro',
  'profile',
  'chat',
  'userid',
  'sessionid',
  'traceid',
] as const;
