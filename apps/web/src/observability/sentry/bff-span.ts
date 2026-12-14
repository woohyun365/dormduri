import * as Sentry from '@sentry/nextjs';
import type { WebBffRequestCompletedEvent } from '../operational/operational-events';
import { BFF_SPAN_OP, SENTRY_SPAN_ATTRIBUTE, type BffSpanName } from './span-privacy';

type BffSpanOutcome = WebBffRequestCompletedEvent['outcome'];
type BffSpanResult = Readonly<{ status?: number; outcome?: BffSpanOutcome }>;

const SPAN_STATUS_ERROR = 2;

function openSpan(input: { name: BffSpanName; operation: string }): Sentry.Span | undefined {
  try {
    if (!Sentry.getClient()) return undefined;
    return Sentry.startInactiveSpan({
      name: input.name,
      op: BFF_SPAN_OP,
      // A step outside a request trace has nothing to belong to, so it does not start a trace of its own.
      onlyIfParent: true,
      attributes: { [SENTRY_SPAN_ATTRIBUTE.operation]: input.operation },
    });
  } catch {
    return undefined;
  }
}

function outcomeFromStatus(status = 200): BffSpanOutcome {
  if (status >= 500) return 'upstream_error';
  return status >= 400 ? 'client_error' : 'success';
}

/** Ends the span. `describe` is missing when the step threw. */
function closeSpan(span: Sentry.Span, describe?: () => BffSpanResult): void {
  try {
    const result = describe?.();
    const outcome = result && (result.outcome ?? outcomeFromStatus(result.status));
    if (outcome) span.setAttribute(SENTRY_SPAN_ATTRIBUTE.outcome, outcome);
    if (result?.status !== undefined) {
      span.setAttribute(SENTRY_SPAN_ATTRIBUTE.statusClass, `${Math.floor(result.status / 100)}xx`);
    }
    if (outcome !== 'success' && outcome !== 'client_error') {
      span.setStatus({ code: SPAN_STATUS_ERROR });
    }
    span.end();
  } catch {
    // A span never decides the BFF response.
  }
}

/**
 * Runs one step of a BFF route handler as a child span of its request.
 *
 * `step` runs exactly once and the caller gets its own value, promise or error, whether Sentry is on, off or failing.
 */
export function withBffSpan<T>(
  input: { name: BffSpanName; operation: string },
  step: () => T,
  describe: (value: Awaited<T>) => BffSpanResult = () => ({}),
): T {
  const span = openSpan(input);
  if (!span) return step();

  let settled: { value: T } | { error: unknown } | undefined;
  const runOnce = (): void => {
    try {
      settled ??= { value: step() };
    } catch (error) {
      settled = { error };
    }
  };
  try {
    Sentry.withActiveSpan(span, runOnce);
  } catch {
    // The SDK failed around the step, so `settled` tells whether the step itself ran.
  }
  if (!settled) runOnce();
  const result = settled as unknown as { value: T } | { error: unknown };

  if ('error' in result) {
    closeSpan(span);
    throw result.error;
  }
  if (result.value instanceof Promise) {
    void result.value.then(
      (value: Awaited<T>) => closeSpan(span, () => describe(value)),
      () => closeSpan(span),
    );
  } else {
    closeSpan(span, () => describe(result.value as Awaited<T>));
  }
  return result.value;
}
