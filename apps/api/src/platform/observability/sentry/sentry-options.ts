import * as Sentry from '@sentry/nestjs';
import { readRecordedRequestRouteTemplate, UNKNOWN_ROUTE } from '../logging/request-route.js';
import { scrubSentryErrorEvent, scrubSentrySpan, toRequestName } from './sentry-scrubbing.js';
import type { SentrySettings } from './sentry-settings.js';

export const SENTRY_TRACE_SAMPLE_RATE = 0.1;

type Complete<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]-?: Complete<T[K]> }
    : T;

/** Every category is off. `satisfies` breaks the build when an SDK update adds one, so it is decided on first. */
const DATA_COLLECTION_OFF = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
  hostName: false,
} satisfies Complete<NonNullable<Sentry.NodeOptions['dataCollection']>>;

const EXCLUDED_INTEGRATIONS = new Set([
  'Console',
  'ContextLines',
  'LocalVariablesAsync',
  'RequestData',
  'Modules',
  'ProcessSession',
  // It keeps the process alive after an unhandled `AbortError`. Without it Node turns every unhandled rejection
  // into an uncaught exception, which Sentry reports before the process exits.
  'OnUnhandledRejection',
  // Replaced below.
  'Http',
]);

// Probes, the metrics scrape and the realtime websocket handshake are not API requests a user waits for.
const UNTRACED_PATH = /^\/(?:health|internal\/metrics|socket\.io)(?:\/|$)/u;

/** The template the global guard recorded, unless no route matched. A raw path never stands in for it. */
export function readRouteTemplate(request: unknown): string | undefined {
  const template = readRecordedRequestRouteTemplate(request);
  return template === UNKNOWN_ROUTE ? undefined : template;
}

/** Only an API request starts a trace: a background job, a socket message or app startup does not. */
export function sampleTrace({
  attributes,
  inheritOrSampleWith,
}: Parameters<NonNullable<Sentry.NodeOptions['tracesSampler']>>[0]): number | boolean {
  const path = attributes?.['url.path'];
  if (attributes?.['sentry.op'] !== 'http.server') return 0;
  if (typeof path !== 'string' || UNTRACED_PATH.test(path)) return 0;
  return inheritOrSampleWith(SENTRY_TRACE_SAMPLE_RATE);
}

function integrations(): Sentry.NodeOptions['integrations'] {
  return [
    Sentry.nestIntegration(),
    ...Sentry.getDefaultIntegrationsWithoutPerformance().filter(
      ({ name }) => !EXCLUDED_INTEGRATIONS.has(name),
    ),
    Sentry.httpIntegration({
      // The SDK default also counts each request as a release health session.
      sessions: false,
      ignoreStaticAssets: false,
      onSpanEnd(span, request) {
        const template = readRouteTemplate(request);
        if (template) span.setAttribute('http.route', template);
        // The children of this request take its last name as their segment name.
        span.updateName(toRequestName(request.method, template));
      },
    }),
    Sentry.prismaIntegration(),
  ];
}

export function buildSentryOptions({
  dsn,
  environment,
  release,
}: SentrySettings): Sentry.NodeOptions {
  return {
    dsn,
    environment,
    release,
    dataCollection: DATA_COLLECTION_OFF,
    sendClientReports: false,
    tracesSampler: sampleTrace,
    // A `sentry-trace` header without this organization's number cannot raise the sample rate.
    strictTraceContinuation: true,
    tracePropagationTargets: [],
    defaultIntegrations: false,
    integrations: integrations(),
    beforeSend: scrubSentryErrorEvent,
    beforeSendSpan: scrubSentrySpan,
    beforeSendLog: () => null,
  };
}
