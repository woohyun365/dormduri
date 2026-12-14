import type * as Sentry from '@sentry/nextjs';
import {
  isOperationalDeviceClass,
  resolveOperationalRouteGroup,
} from '../operational/operational-context';
import type { OperationalDeviceClass } from '../operational/operational-events';

export type StreamedSpan = ReturnType<typeof Sentry.spanToJSON>;
type SpanAttributes = StreamedSpan['attributes'];

/** Attributes this app sets on its own spans. The values stay a closed, low-cardinality set. */
export const SENTRY_SPAN_ATTRIBUTE = {
  deviceClass: 'dormduri.device_class',
  operation: 'dormduri.operation',
  outcome: 'dormduri.outcome',
  statusClass: 'dormduri.status_class',
} as const;

/** The op of the spans that the BFF helper opens inside a route handler. */
export const BFF_SPAN_OP = 'bff.step';
export const BFF_SPAN_NAMES = ['bff.upstream', 'bff.session_cookie'] as const;
export type BffSpanName = (typeof BFF_SPAN_NAMES)[number];

/** The op of the spans a browser controller opens around one action of the member, such as a form submit. */
export const ACTION_SPAN_OP = 'ui.action';
export const ACTION_SPAN_NAMES = [
  'auth.login.submit',
  'auth.signup.submit',
  'auth.password_change.submit',
] as const;
export type ActionSpanName = (typeof ACTION_SPAN_NAMES)[number];

function actionSpanName(name: unknown): ActionSpanName | undefined {
  return ACTION_SPAN_NAMES.find((allowed) => allowed === name);
}

const SEGMENT_NAME = 'sentry.segment.name';
const FALLBACK_NAME = 'other';

const FIXED_NAMES: Readonly<Record<string, string>> = {
  'ui.webvital.lcp': 'LCP',
  'ui.webvital.cls': 'CLS',
};
const WEB_VITAL_VALUE_ATTRIBUTES = ['lcp', 'inp', 'cls', 'ttfb', 'fcp'].map(
  (metric) => `browser.web_vital.${metric}.value`,
);
// A stream span carries its release, environment, op and segment only as attributes.
const SDK_COMMON_ATTRIBUTES = [
  'sentry.op',
  'sentry.origin',
  'sentry.release',
  'sentry.environment',
  'sentry.segment.id',
  'sentry.trace_lifecycle',
  'sentry.sdk.name',
  'sentry.sdk.version',
];
const BOUNDED_TOKEN = /^[a-z0-9][a-z0-9_.]{0,79}$/u;
const HTTP_METHOD = /^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/u;
const PROXY_NAME_PREFIX = 'middleware ';
// Static segments of this app's routes have no digits or capitals, so an identifier in a raw path does not match.
const ROUTE_TEMPLATE = /^\/(?:(?:_?[a-z]+(?:-[a-z]+)*|\[[A-Za-z]+\])(?:\/|$))*$/u;

/**
 * Spans that are never created: everything outside the request trace, Web Vitals and this app's own spans.
 * Resource, paint, long task and user timing spans, and Next.js internals, fall under it.
 */
export const SENTRY_IGNORED_SPANS = [
  {
    op: /^(?!(?:pageload|navigation|middleware|bff\.step|ui\.action|http\.(?:client|server)|ui\.webvital\.(?:lcp|cls)|ui\.interaction\.[a-z]+)$)/u,
  },
  { attributes: { 'next.span_type': /^(?!(?:BaseServer\.handleRequest|Middleware\.execute)$)/u } },
];

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** `METHOD /route/[template]`, or only the method when the route is missing or may be a raw path. */
function safeServerRequestName(method: unknown, route: unknown): string {
  const name = text(route);
  const safeMethod = text(method);
  if (!safeMethod || !HTTP_METHOD.test(safeMethod)) return FALLBACK_NAME;
  return name && ROUTE_TEMPLATE.test(name) ? `${safeMethod} ${name}` : safeMethod;
}

/** A name the SDK built from a method and a route, with `middleware` in front for a run of `proxy.ts`. */
function safeBuiltName(name: string): string {
  const isProxy = name.startsWith(PROXY_NAME_PREFIX);
  const [method, ...route] = name.slice(isProxy ? PROXY_NAME_PREFIX.length : 0).split(' ');
  const request = safeServerRequestName(method, route.join(' '));
  return isProxy && request !== FALLBACK_NAME ? `${PROXY_NAME_PREFIX}${request}` : request;
}

/** The SDK puts the route of a proxy run only in the span name, and the route of a request only in `http.route`. */
export function safeServerSpanName({
  name,
  attributes,
}: Pick<StreamedSpan, 'name' | 'attributes'>): string {
  if (name.startsWith(PROXY_NAME_PREFIX)) return safeBuiltName(name);
  return safeServerRequestName(
    attributes['http.request.method'] ?? attributes['http.method'],
    attributes['http.route'],
  );
}

function safeSegmentName(value: unknown): string | undefined {
  const name = text(value);
  if (!name) return undefined;
  // Browser segments are paths, the fixed names `Pageload` and `Navigation`, or an action span that began a trace.
  if (name.startsWith('/')) return resolveOperationalRouteGroup(name);
  return actionSpanName(name) ?? safeBuiltName(name);
}

function spanName(span: StreamedSpan, attributes: SpanAttributes): string {
  const op = text(attributes['sentry.op']);
  const method = attributes['http.request.method'] ?? attributes['http.method'];

  if (op === 'pageload' || op === 'navigation') {
    return resolveOperationalRouteGroup(text(attributes['url.path']) ?? FALLBACK_NAME);
  }
  if (op === 'http.server' || op === 'middleware') return safeServerSpanName(span);
  if (op === 'http.client') {
    const target = text(attributes['sentry.origin'])?.startsWith('auto.http.browser')
      ? text(attributes['url.path'])?.startsWith('/api/')
        ? 'bff'
        : 'page'
      : 'api';
    return `${safeServerRequestName(method, undefined)} ${target}`;
  }
  if (op === BFF_SPAN_OP) {
    return BFF_SPAN_NAMES.find((name) => name === span.name) ?? FALLBACK_NAME;
  }
  if (op === ACTION_SPAN_OP) return actionSpanName(span.name) ?? FALLBACK_NAME;
  if (op?.startsWith('ui.interaction.')) return 'INP';
  return (op && FIXED_NAMES[op]) ?? FALLBACK_NAME;
}

function statusClass(attributes: SpanAttributes): string | undefined {
  const own = text(attributes[SENTRY_SPAN_ATTRIBUTE.statusClass]);
  if (own) return /^(?:[2-5]xx|none)$/u.test(own) ? own : undefined;
  const status = Number(attributes['http.response.status_code'] ?? attributes['http.status_code']);
  return status >= 100 && status < 600 ? `${Math.floor(status / 100)}xx` : undefined;
}

function safeAttributes(attributes: SpanAttributes, deviceClass: unknown): SpanAttributes {
  const safe: SpanAttributes = {};
  for (const key of SDK_COMMON_ATTRIBUTES) safe[key] = text(attributes[key]);
  for (const key of WEB_VITAL_VALUE_ATTRIBUTES) {
    const value = attributes[key];
    if (typeof value === 'number' && Number.isFinite(value)) safe[key] = value;
  }
  safe[SEGMENT_NAME] = safeSegmentName(attributes[SEGMENT_NAME]);
  safe[SENTRY_SPAN_ATTRIBUTE.statusClass] = statusClass(attributes);
  safe[SENTRY_SPAN_ATTRIBUTE.deviceClass] = isOperationalDeviceClass(deviceClass)
    ? deviceClass
    : undefined;
  for (const key of [SENTRY_SPAN_ATTRIBUTE.operation, SENTRY_SPAN_ATTRIBUTE.outcome]) {
    const value = text(attributes[key]);
    if (value && BOUNDED_TOKEN.test(value)) safe[key] = value;
  }
  return Object.fromEntries(Object.entries(safe).filter(([, value]) => value !== undefined));
}

/**
 * Rebuilds a span from the allowed fields. The SDK sends the original span when this callback throws or returns
 * nothing, so every failure ends in a span that has only identifiers, times and a fixed name.
 */
export function scrubSentrySpan(
  span: StreamedSpan,
  context: { deviceClass?: OperationalDeviceClass } = {},
): StreamedSpan {
  const identity = {
    trace_id: span.trace_id,
    span_id: span.span_id,
    parent_span_id: span.parent_span_id,
    start_timestamp: span.start_timestamp,
    end_timestamp: span.end_timestamp,
    is_segment: span.is_segment,
  };
  try {
    return {
      ...identity,
      name: spanName(span, span.attributes),
      status: span.status === 'error' ? 'error' : 'ok',
      attributes: safeAttributes(span.attributes, context.deviceClass),
      // The only link is the previous trace of this tab, which the SDK keeps in memory.
      links: span.links?.map((link) => ({
        trace_id: link.trace_id,
        span_id: link.span_id,
        sampled: link.sampled,
      })),
    };
  } catch {
    return { ...identity, name: FALLBACK_NAME, status: 'ok', attributes: {} };
  }
}
