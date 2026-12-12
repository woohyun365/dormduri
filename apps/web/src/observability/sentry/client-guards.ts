import * as Sentry from '@sentry/nextjs';
import { safeServerRequestName } from './span-privacy';

type SentryClient = NonNullable<ReturnType<typeof Sentry.getClient>>;

/**
 * Names that reach Sentry or a request header without passing `beforeSendSpan`.
 * Call it right after `Sentry.init`: the hooks must run after the ones the SDK registers there.
 */
export function installSentryNameGuards(client: SentryClient | undefined): void {
  if (!client) return;

  // The trace header of each envelope and the `baggage` request header carry the segment name as is.
  client.on('createDsc', (dsc) => {
    delete dsc.transaction;
  });

  // The SDK reads a segment's name again when it sends the segment's children, and for a rendering error
  // Next.js puts the raw request path there.
  client.on('spanEnd', (span) => {
    const { attributes, is_segment: isSegment } = Sentry.spanToJSON(span);
    if (!isSegment || !attributes['next.span_type']) return;
    span.updateName(
      safeServerRequestName(
        attributes['http.request.method'] ?? attributes['http.method'],
        attributes['http.route'],
      ),
    );
  });
}
