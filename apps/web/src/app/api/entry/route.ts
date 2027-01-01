import { NextResponse, type NextRequest } from 'next/server';
import {
  entrySignalRequestSchema,
  entrySignalResponseSchema,
  type EntrySignalRequest,
} from '@repo/product-metrics-contract';
import {
  clearEntryCookie,
  hasEntryCookie,
  readEntryCookie,
  setEntryCookie,
  type KeptEntry,
} from '@/app/api/_bff/entry/entry-cookie';
import { forwardBffRequest } from '@/app/api/_bff/forward';
import { refuseForeignOrigin } from '@/app/api/_bff/request-origin';
import { buildSafeBffErrorResponse } from '@/app/api/_bff/security';
import { resolveAuthCookieNames } from '@/config/auth-cookie.config';
import { koreanDay } from '@/observability/entry/korean-day';

/** Shorter than the browser waits. A count that comes late is not worth holding a request open for. */
const COUNT_TIMEOUT_MS = 2_000;

/** `settled` is false when the browser may send the same signal again. It is 200 all the same: the page did nothing wrong. */
const answer = (settled: boolean) =>
  NextResponse.json({ settled }, { headers: { 'Cache-Control': 'no-store' } });

async function readSignal(
  request: NextRequest,
): Promise<{ signal: EntrySignalRequest; reopened: boolean } | null> {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== 'object' || body === null) return null;
  const { reopened, ...rest } = body as Record<string, unknown>;
  const signal = entrySignalRequestSchema.safeParse(rest);
  return signal.success && typeof reopened === 'boolean' ? { signal: signal.data, reopened } : null;
}

/**
 * Whether the signal's own source takes the place of the kept one. A name does, UNKNOWN never does, and a page opened
 * again is no new arrival: its address only fills in for a source that is still unknown.
 */
function takesPlace(signal: EntrySignalRequest, reopened: boolean, kept: KeptEntry | null) {
  if (!kept) return true;
  const named = 'tags' in signal || signal.channel !== 'UNKNOWN';
  return named && (!reopened || kept.source.channel === 'UNKNOWN');
}

// A browser that is not logged in tells of a step. This route keeps where the visitor came from in a cookie, holds each
// step to once a Korean day and passes the rest on to the count (packages/product-metrics/contract). No cookie, session
// or authorization goes with it; the visitor's address goes only as the one `x-forwarded-for` value the public edge
// wrote, which the API rate limit keys on.
export async function POST(request: NextRequest) {
  const refusal = refuseForeignOrigin(request);
  if (refusal) return refusal;
  const read = await readSignal(request);
  if (!read) return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  // A member's visit is not one of these. The browser cannot tell, as a login is in cookies it does not see.
  const login = resolveAuthCookieNames();
  if (request.cookies.has(login.access) || request.cookies.has(login.renewal)) return answer(true);

  const { signal, reopened } = read;
  const { action } = signal;
  const kept = readEntryCookie(request);
  const takes = takesPlace(signal, reopened, kept);

  const today = koreanDay();
  if (kept?.countedOn === today && kept.actions.includes(action)) {
    const response = answer(true);
    // Tags are left for the next step to carry: only a count looks a link up. A visitor who goes no further keeps the
    // channel of before (docs/architecture/frontend/web-observability.md).
    if (takes && 'channel' in signal) {
      const { channel, entryPage, linkId } = signal;
      setEntryCookie(response, {
        ...kept,
        source: { channel, entryPage, linkId },
        decidedOn: today,
      });
    }
    return response;
  }

  const counted = await countSignal(request, takes || !kept ? signal : { action, ...kept.source });
  if (!counted || (!counted.counted && counted.reason === 'FAILED')) return answer(false);

  const response = answer(true);
  if (!counted.counted) {
    if (hasEntryCookie(request)) clearEntryCookie(response);
    return response;
  }
  setEntryCookie(response, {
    source: counted.source,
    decidedOn: takes || !kept ? counted.day : kept.decidedOn,
    countedOn: counted.day,
    actions: kept?.countedOn === counted.day ? [...kept.actions, action] : [action],
  });
  return response;
}

/** The service's answer; null for a refusal, a late one and any other shape. */
async function countSignal(request: NextRequest, signal: EntrySignalRequest) {
  const response = await forwardBffRequest({
    request,
    operation: 'entry.signal.count',
    method: 'POST',
    path: '/api/entry/signals',
    bodyMode: 'json',
    body: JSON.stringify(signal),
    timeoutMs: COUNT_TIMEOUT_MS,
    responseSchema: entrySignalResponseSchema,
  });
  const result = entrySignalResponseSchema.safeParse(await response.json().catch(() => null));
  return result.success ? result.data : null;
}
