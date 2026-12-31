import * as Sentry from '@sentry/nextjs';

const TRACE_ID = /^[0-9a-f]{32}$/u;

/**
 * The number Sentry gave the trace of the request this code runs in, sampled or not. It joins the request's log line to
 * its error event and tells nothing of the member. Undefined while Sentry is off.
 */
export function readRequestTraceId(): string | undefined {
  try {
    if (!Sentry.getClient()) return undefined;
    // `<trace id>-<span id>-<0|1>`, the header the SDK would send on.
    const traceId = Sentry.getTraceData()['sentry-trace']?.split('-')[0];
    return traceId !== undefined && TRACE_ID.test(traceId) ? traceId : undefined;
  } catch {
    // Sentry is fail-open and never decides the BFF response.
    return undefined;
  }
}
