import 'server-only';

import { supportFaqListResponseSchema, type SupportFaqItem } from '@repo/shared/support';
import { headers } from 'next/headers';
import { readConfiguredUpstreamJson } from '@/app/api/_bff/server-read';

/**
 * How long the landing waits for its questions, the same as for the revision notices: a stalled API would otherwise
 * hold the whole first response.
 */
export const LANDING_FAQ_TIMEOUT_MS = 500;

/**
 * The published questions marked for the landing, in their order. No answer in time, a refused one, or a server whose
 * settings cannot be read (the shared read then throws) is no question: the landing draws the rest.
 */
export async function loadLandingFaq(): Promise<readonly SupportFaqItem[]> {
  return readLandingFaq().catch(() => []);
}

async function readLandingFaq(): Promise<readonly SupportFaqItem[]> {
  const answer = await readConfiguredUpstreamJson({
    path: '/api/support/faq?surface=LANDING',
    allowedPathPrefix: '/api',
    operation: 'support.faq.landing',
    requestHeaders: await headers(),
    responseSchema: supportFaqListResponseSchema,
    timeoutMs: LANDING_FAQ_TIMEOUT_MS,
  });
  return answer.ok ? answer.data.items : [];
}
