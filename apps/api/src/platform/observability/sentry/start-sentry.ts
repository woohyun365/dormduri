import * as Sentry from '@sentry/nestjs';
import { buildSentryOptions, readRouteTemplate } from './sentry-options.js';
import { toRequestName } from './sentry-scrubbing.js';
import type { SentrySettings } from './sentry-settings.js';
import { setServerErrorReporter } from './server-error-reporter.js';

export function startSentry(settings: SentrySettings): void {
  Sentry.init(buildSentryOptions(settings));
  setServerErrorReporter((exception, request) => {
    const { method } = request as { method?: unknown };
    Sentry.captureException(exception, {
      data: { transaction: toRequestName(method, readRouteTemplate(request)) },
      mechanism: { type: 'auto.http.nestjs.api_exception_filter', handled: false },
    });
  });
}
