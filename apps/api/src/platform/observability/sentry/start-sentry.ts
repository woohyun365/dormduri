import * as Sentry from '@sentry/nestjs';
import { setTraceIdReader } from './request-trace.js';
import { buildSentryOptions, readRouteTemplate } from './sentry-options.js';
import { toRequestName } from './sentry-scrubbing.js';
import type { SentrySettings } from './sentry-settings.js';
import { setServerErrorReporter } from './server-error-reporter.js';

export function startSentry(settings: SentrySettings): void {
  Sentry.init(buildSentryOptions(settings));
  // The header names the trace of the running request even when the sample left it out: `<trace id>-<span id>-<0|1>`.
  setTraceIdReader(() => Sentry.getTraceData()['sentry-trace']?.split('-')[0]);
  setServerErrorReporter((exception, request) => {
    const { method } = request as { method?: unknown };
    Sentry.captureException(exception, {
      data: { transaction: toRequestName(method, readRouteTemplate(request)) },
      mechanism: { type: 'auto.http.nestjs.api_exception_filter', handled: false },
    });
  });
}
