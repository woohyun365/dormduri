export type TraceIdReader = () => string | undefined;

const TRACE_ID = /^[0-9a-f]{32}$/u;

let reader: TraceIdReader | undefined;

/** `instrument.ts` connects Sentry here, as it does the error reporter. Without a DSN nothing does. */
export function setTraceIdReader(next: TraceIdReader | undefined): void {
  reader = next;
}

/**
 * The number Sentry gave the trace this code runs in, sampled or not. A random value: it tells a request, never who
 * made it. Undefined while Sentry is off, and a failing SDK never reaches the request.
 */
export function readTraceId(): string | undefined {
  try {
    const traceId = reader?.();
    return traceId !== undefined && TRACE_ID.test(traceId) ? traceId : undefined;
  } catch {
    return undefined;
  }
}
