import { readSentrySettings } from './platform/observability/sentry/sentry-settings.js';

// Node loads this file with `--import` before `main.js`, so Sentry can instrument the modules that load after it.
function warnSentryOff(reason: string): void {
  process.stderr.write(`${JSON.stringify({ level: 'warn', event: 'api_sentry_off', reason })}\n`);
}

const settings = await readSentrySettings(process.env, warnSentryOff);
if (settings) {
  try {
    const { startSentry } = await import('./platform/observability/sentry/start-sentry.js');
    startSentry(settings);
  } catch {
    warnSentryOff('START_FAILED');
  }
}
