import * as Sentry from '@sentry/nextjs';
import { ACTION_SPAN_OP, SENTRY_SPAN_ATTRIBUTE, type ActionSpanName } from './span-privacy';

/** What came of the action: the service took it, the service refused it, or no answer came. */
export type ActionSpanOutcome = 'success' | 'rejected' | 'failed';

const SPAN_STATUS_ERROR = 2;

function openSpan(name: ActionSpanName): Sentry.Span | undefined {
  try {
    if (!Sentry.getClient()) return undefined;
    // An action starts long after the page load, so it begins a trace of its own when nothing else is running.
    return Sentry.startInactiveSpan({ name, op: ACTION_SPAN_OP });
  } catch {
    return undefined;
  }
}

function closeSpan(span: Sentry.Span, outcome: ActionSpanOutcome): void {
  try {
    span.setAttribute(SENTRY_SPAN_ATTRIBUTE.outcome, outcome);
    if (outcome === 'failed') span.setStatus({ code: SPAN_STATUS_ERROR });
    span.end();
  } catch {
    // A span never decides what the screen does.
  }
}

/**
 * Runs one action of the member as a span that holds only its name, its outcome and its time. The requests the action
 * makes while it starts belong to that span, so the BFF and the API join its trace.
 *
 * `action` runs exactly once and the caller gets its own promise, answer or error, whether Sentry is on, off or failing.
 */
export function withActionSpan<T>(
  name: ActionSpanName,
  action: () => Promise<T>,
  outcomeOf: (answer: T) => ActionSpanOutcome,
): Promise<T> {
  const span = openSpan(name);
  if (!span) return action();

  let started: { promise: Promise<T> } | { error: unknown } | undefined;
  const runOnce = (): void => {
    try {
      started ??= { promise: action() };
    } catch (error) {
      started = { error };
    }
  };
  try {
    Sentry.withActiveSpan(span, runOnce);
  } catch {
    // The SDK failed around the action, so `started` tells whether the action itself ran.
  }
  if (!started) runOnce();
  const result = started as unknown as { promise: Promise<T> } | { error: unknown };

  if ('error' in result) {
    closeSpan(span, 'failed');
    throw result.error;
  }
  return result.promise.then(
    (answer) => {
      let outcome: ActionSpanOutcome = 'failed';
      try {
        outcome = outcomeOf(answer);
      } catch {
        // An answer the caller cannot read is still the caller's to handle.
      }
      closeSpan(span, outcome);
      return answer;
    },
    (error: unknown) => {
      closeSpan(span, 'failed');
      throw error;
    },
  );
}
