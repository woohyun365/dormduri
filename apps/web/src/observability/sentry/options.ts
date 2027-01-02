import type { BrowserOptions, NodeOptions } from '@sentry/nextjs';
import { resolveOperationalDeviceClass } from '../operational/operational-context';
import { createRecordingSentryTransport } from './recording-transport';
import { readSentryRuntimeConfig, type SentryRuntimeConfig } from './config';
import { scrubSentryBreadcrumb, scrubSentryErrorEvent } from './privacy';
import { resolveSentryTraceSampleRate } from './sampling';
import { SENTRY_IGNORED_SPANS, scrubSentrySpan } from './span-privacy';

const LOCAL_RECORDING_DSN = 'https://public@example.invalid/1';

type RuntimeOptions = BrowserOptions | NodeOptions;
type SentryIntegration = Extract<
  NonNullable<NodeOptions['integrations']>,
  readonly unknown[]
>[number];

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
} satisfies Complete<NonNullable<RuntimeOptions['dataCollection']>>;

const BROWSER_EXCLUDED_INTEGRATIONS = ['replay', 'feedback', 'browsersession'];
const SERVER_EXCLUDED_INTEGRATIONS = [
  'replay',
  'feedback',
  'console',
  'contextlines',
  'localvariables',
  'requestdata',
  'modules',
  'processsession',
];

type RuntimePolicy = Readonly<{
  excludedIntegrations: readonly string[];
  tracePropagationTargets: RegExp[];
}>;

function commonOptions(config: SentryRuntimeConfig, policy: RuntimePolicy): RuntimeOptions {
  const useRecordingTransport = config.localRecordingEnabled;
  // Without a rate the SDK creates no span. A rate of 0 would still follow a sampled incoming trace.
  const tracesSampleRate = config.performanceEnabled
    ? resolveSentryTraceSampleRate({ enabled: true, configuredRate: config.tracesSampleRate })
    : undefined;

  return {
    dsn: useRecordingTransport ? LOCAL_RECORDING_DSN : config.dsn,
    enabled: config.captureEnabled,
    environment: config.environment,
    release: config.release,
    dataCollection: DATA_COLLECTION_OFF,
    sendClientReports: false,
    attachStacktrace: true,
    tracesSampleRate,
    // A `sentry-trace` header without this organization's number cannot raise the sample rate.
    strictTraceContinuation: true,
    tracePropagationTargets: policy.tracePropagationTargets,
    ignoreSpans: SENTRY_IGNORED_SPANS,
    beforeSend(event, hint) {
      return config.runtimeErrorsEnabled ? scrubSentryErrorEvent(event, hint) : null;
    },
    beforeBreadcrumb: scrubSentryBreadcrumb,
    beforeSendSpan: (span) => scrubSentrySpan(span),
    beforeSendLog: () => null,
    integrations(defaultIntegrations) {
      return defaultIntegrations.filter((integration) => {
        const integrationName = integration.name.toLowerCase();
        if (policy.excludedIntegrations.some((name) => integrationName.includes(name)))
          return false;
        if (
          !config.runtimeErrorsEnabled &&
          ['globalhandlers', 'trycatch', 'browserapierrors', 'captureconsole'].includes(
            integrationName,
          )
        ) {
          return false;
        }
        return true;
      });
    },
    ...(useRecordingTransport
      ? {
          transport: () =>
            createRecordingSentryTransport({
              reject: process.env.NEXT_PUBLIC_SENTRY_RECORDING_TRANSPORT_REJECT === '1',
            }),
        }
      : {}),
  };
}

/** Same-origin BFF paths. The SDK also compares the path alone for a same-origin request. */
const BROWSER_PROPAGATION_TARGETS = [/^\/api\//u];

export function buildClientSentryOptions(
  config: SentryRuntimeConfig = readSentryRuntimeConfig('client'),
): BrowserOptions {
  const deviceClass =
    typeof window === 'undefined' ? undefined : resolveOperationalDeviceClass(window.innerWidth);
  return {
    ...(commonOptions(config, {
      excludedIntegrations: BROWSER_EXCLUDED_INTEGRATIONS,
      tracePropagationTargets: BROWSER_PROPAGATION_TARGETS,
    }) as BrowserOptions),
    beforeSendSpan: (span) => scrubSentrySpan(span, { deviceClass }),
  };
}

function apiPropagationTargets(apiUpstreamUrl: string | undefined): RegExp[] {
  if (!apiUpstreamUrl || !URL.canParse(apiUpstreamUrl)) return [];
  const origin = new URL(apiUpstreamUrl).origin.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return [new RegExp(`^${origin}(?:/|$)`, 'u')];
}

type ServerOptionsInput = Readonly<{
  apiUpstreamUrl?: string;
  /** Replaces the SDK's default integration of the same name. */
  integrations?: readonly SentryIntegration[];
}>;

export function buildServerSentryOptions(
  config: SentryRuntimeConfig = readSentryRuntimeConfig('node'),
  input: ServerOptionsInput = {},
): NodeOptions {
  const options = commonOptions(config, {
    excludedIntegrations: SERVER_EXCLUDED_INTEGRATIONS,
    tracePropagationTargets: apiPropagationTargets(input.apiUpstreamUrl),
  }) as NodeOptions;
  const replacements = input.integrations ?? [];
  const keepAllowed = options.integrations as (
    defaults: SentryIntegration[],
  ) => SentryIntegration[];
  return {
    ...options,
    integrations: (defaults) => [
      ...keepAllowed(defaults).filter(
        ({ name }) => !replacements.some((replacement) => replacement.name === name),
      ),
      ...replacements,
    ],
  };
}

export function buildEdgeSentryOptions(
  config: SentryRuntimeConfig = readSentryRuntimeConfig('edge'),
  input: ServerOptionsInput = {},
): NodeOptions {
  return buildServerSentryOptions(config, input);
}
