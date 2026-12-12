import type * as Sentry from '@sentry/nestjs';

type ErrorEvent = Parameters<NonNullable<Sentry.NodeOptions['beforeSend']>>[0];
type EventHint = Parameters<NonNullable<Sentry.NodeOptions['beforeSend']>>[1];
type StreamedSpan = ReturnType<typeof Sentry.spanToJSON>;
type SpanAttributes = StreamedSpan['attributes'];

// A stream span carries its release, environment, op and segment only as attributes.
const SDK_COMMON_ATTRIBUTES = [
  'sentry.op',
  'sentry.origin',
  'sentry.release',
  'sentry.environment',
  'sentry.segment.id',
  'sentry.segment.name',
  'sentry.trace_lifecycle',
  'sentry.sdk.name',
  'sentry.sdk.version',
];
const HTTP_METHOD = /^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/u;
// A class, a method (`AuthController.login`) or an error name.
const CODE_NAME = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?$/u;
const PRISMA_STEP = /^prisma:client:[a-z_]+$/u;
const FALLBACK_NAME = 'other';

function matching(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === 'string' && pattern.test(value) ? value : undefined;
}

/** `METHOD /route/:template`, or only the method when no route matched the request. */
export function toRequestName(method: unknown, routeTemplate?: string): string {
  const safeMethod = matching(method, HTTP_METHOD) ?? FALLBACK_NAME;
  return routeTemplate ? `${safeMethod} ${routeTemplate}` : safeMethod;
}

/** The name and the attributes to keep for each kind of span. An unknown kind keeps neither. */
function describeSpan(span: StreamedSpan): { name: string; attributes: SpanAttributes } {
  const { attributes } = span;
  const origin = String(attributes['sentry.origin']);
  const op = attributes['sentry.op'];
  const request = {
    'http.request.method': matching(attributes['http.request.method'], HTTP_METHOD),
    'http.response.status_code': attributes['http.response.status_code'],
  };

  if (op === 'http.server') {
    // Only `httpIntegration`'s end hook sets the route of this span, from the template the global guard recorded.
    const route = attributes['http.route'];
    return {
      name: toRequestName(request['http.request.method'], route as string | undefined),
      attributes: { ...request, 'http.route': route },
    };
  }
  if (op === 'http.client') {
    return { name: toRequestName(request['http.request.method']), attributes: request };
  }
  if (origin === 'auto.db.prisma') {
    const model = matching(attributes.model, CODE_NAME);
    const operation = matching(attributes.method, CODE_NAME);
    const step = op === 'db' ? 'prisma:client:db_query' : matching(span.name, PRISMA_STEP);
    return {
      name: [model, operation].filter(Boolean).join('.') || (step ?? FALLBACK_NAME),
      attributes: { 'db.collection.name': model, 'db.operation.name': operation },
    };
  }
  if (origin.startsWith('auto.http.nestjs') || origin.startsWith('auto.middleware.nestjs')) {
    return { name: matching(span.name, CODE_NAME) ?? String(op), attributes: {} };
  }
  return { name: FALLBACK_NAME, attributes: {} };
}

/**
 * Rebuilds a span from the allowed fields. The SDK sends the original span when this callback throws or returns
 * nothing, so every failure ends in a span that has only identifiers, times and a fixed name.
 */
export function scrubSentrySpan(span: StreamedSpan): StreamedSpan {
  const identity = {
    trace_id: span.trace_id,
    span_id: span.span_id,
    parent_span_id: span.parent_span_id,
    start_timestamp: span.start_timestamp,
    end_timestamp: span.end_timestamp,
    is_segment: span.is_segment,
  };
  try {
    const { name, attributes } = describeSpan(span);
    for (const key of SDK_COMMON_ATTRIBUTES) attributes[key] = span.attributes[key];
    return {
      ...identity,
      name,
      status: span.status === 'error' ? 'error' : 'ok',
      attributes: Object.fromEntries(
        Object.entries(attributes).filter(([, value]) => value !== undefined),
      ),
    };
  } catch {
    return { ...identity, name: FALLBACK_NAME, status: 'ok', attributes: {} };
  }
}

type ExceptionValue = NonNullable<NonNullable<ErrorEvent['exception']>['values']>[number];

function scrubException({ type, mechanism, stacktrace }: ExceptionValue): ExceptionValue {
  const name = matching(type, CODE_NAME) ?? 'Error';
  return {
    type: name,
    // The message may quote user input, so the name replaces it.
    value: name,
    mechanism: mechanism && { type: mechanism.type, handled: mechanism.handled },
    stacktrace: stacktrace && {
      frames: stacktrace.frames?.map((frame) => ({
        filename: frame.filename,
        abs_path: frame.abs_path,
        function: frame.function,
        module: frame.module,
        lineno: frame.lineno,
        colno: frame.colno,
        in_app: frame.in_app,
      })),
    },
  };
}

/** Rebuilds an error event from the allowed fields. The SDK drops the event when this callback throws. */
export function scrubSentryErrorEvent(event: ErrorEvent, hint: EventHint): ErrorEvent {
  const trace = event.contexts?.trace;
  return {
    type: event.type,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    environment: event.environment,
    release: event.release,
    // The SDK names the event after the raw path. Only the exception filter knows the route template.
    transaction: (hint.data as { transaction?: string } | undefined)?.transaction,
    // `null` also keeps Sentry from filling in the sender's address.
    user: { ip_address: null },
    contexts: trace && {
      trace: {
        trace_id: trace.trace_id,
        span_id: trace.span_id,
        parent_span_id: trace.parent_span_id,
      },
    },
    exception: event.exception && { values: event.exception.values?.map(scrubException) },
    debug_meta: event.debug_meta && {
      images: event.debug_meta.images?.flatMap((image) =>
        image.type === 'sourcemap'
          ? [{ type: image.type, code_file: image.code_file, debug_id: image.debug_id }]
          : [],
      ),
    },
  };
}
