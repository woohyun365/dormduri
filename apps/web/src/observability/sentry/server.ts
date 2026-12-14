import * as Sentry from '@sentry/nextjs';
import { installSentryNameGuards } from './client-guards';
import { readSentryRuntimeConfig } from './config';
import { buildServerSentryOptions } from './options';

let initialized = false;

export function initializeSentryServer(): boolean {
  if (initialized) return true;
  try {
    const config = readSentryRuntimeConfig('node');
    if (!config.captureEnabled) return false;
    installSentryNameGuards(
      Sentry.init(
        buildServerSentryOptions(config, {
          apiUpstreamUrl: process.env.API_URL,
          // The SDK default also counts each request as a release health session.
          integrations: [
            Sentry.httpIntegration({ disableIncomingRequestSpans: true, sessions: false }),
          ],
        }),
      ),
    );
    initialized = true;
    return true;
  } catch {
    return false;
  }
}
