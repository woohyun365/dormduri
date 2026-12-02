import {
  legalDocumentKindSchema,
  legalDocumentPageResponseSchema,
  legalRevisionNoticesResponseSchema,
  legalVersionComparisonSchema,
  legalVersionKeySchema,
  type LegalDocumentKind,
  type LegalDocumentPageResponse,
  type LegalRevisionNoticesResponse,
  type LegalVersionComparison,
  type LegalVersionKey,
} from '@repo/legal-contract';
import { getWebEnv } from '@/config/env';
import { createOperationalEventEnvelope } from '@/observability/operational/operational-context';
import {
  LEGAL_LAST_SUCCESS_WRITE_ERROR_CODES,
  type WebLegalLastSuccessEvent,
  type WebLegalLastSuccessWriteErrorCode,
} from '@/observability/operational/operational-events';
import { recordServerOperationalEvent } from '@/observability/operational/server-runtime';
import type { LegalLoadResult } from '../model/legal-document.types';
import { readLegalPublicResponse } from './legal-document.api';
import {
  readLegalLastSuccess,
  removeLegalLastSuccess,
  writeLegalLastSuccess,
  type LegalLastSuccessKey,
} from './legal-last-success.store';

// Public legal reading for the Web server. Each loader call asks the user API at most once, with a short timeout. A
// contract response is the published version (the API answers from the database or from its in-memory versions; the
// Web cannot and need not tell them apart). By default it is kept as the last success of that request, the API 404 for
// a version address clears the kept file, and any other failure answers the kept file, else nothing; the caller's
// `lastSuccess` option can skip the API or the kept copy. The Web never computes which version is current or
// scheduled: the API owns those rules.

/** Shorter than the deploy smoke request (10 s); the API database read limit (1.5 s) is shorter still. */
export const LEGAL_DOCUMENT_REQUEST_TIMEOUT_MS = 3_000;

export interface LegalLoaderOptions {
  readonly fetcher?: typeof fetch;
  /** The last success directory; the Web env names it by default. */
  readonly directory?: string;
  readonly now?: () => Date;
  /**
   * A shorter wait for the API than LEGAL_DOCUMENT_REQUEST_TIMEOUT_MS, for a caller whose page must not
   * wait for it (the landing revision line, Owner 2026-11-26). After it the kept copy or 'unavailable' answers.
   */
  readonly timeoutMs?: number;
  /**
   * How the kept copy (the last success) is used. `keep` (default) keeps every API answer and answers
   * the kept copy when the API does not answer. `only` answers the kept copy without asking the API,
   * for a caller that already knows the API did not answer (the document page's comparison after the
   * page itself fell back). `none` neither keeps nor answers a copy, for a caller that draws only an
   * API answer (the landing revision line).
   */
  readonly lastSuccess?: 'keep' | 'only' | 'none';
}

type LegalEventFields = Pick<WebLegalLastSuccessEvent, 'endpoint' | 'documentKind' | 'versionKey'>;

function apiUrl(path: string): string {
  const baseUrl = new URL(getWebEnv().apiUpstreamUrl);
  const basePath = baseUrl.pathname === '/' ? '' : baseUrl.pathname.replace(/\/+$/, '');
  return new URL(`${basePath}${path}`, baseUrl.origin).toString();
}

/** A version given in a URL: absent, or a real `YYYY-MM-DD` date. Anything else names no version. */
function versionKeyOf(value: unknown): LegalVersionKey | 'current' | null {
  if (value === undefined) return 'current';
  const parsed = legalVersionKeySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function writeErrorCode(error: unknown): WebLegalLastSuccessWriteErrorCode {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  return (LEGAL_LAST_SUCCESS_WRITE_ERROR_CODES as readonly string[]).includes(code)
    ? (code as WebLegalLastSuccessWriteErrorCode)
    : 'OTHER';
}

function recordLegalEvent(
  action: WebLegalLastSuccessEvent['action'],
  fields: LegalEventFields,
  detail: { checkedAt?: string; errorCode?: WebLegalLastSuccessWriteErrorCode } = {},
): void {
  try {
    const env = getWebEnv().operationalTelemetry;
    recordServerOperationalEvent({
      ...createOperationalEventEnvelope({
        pathname: '/legal',
        environment: env.environment,
        release: env.release,
      }),
      eventName: 'web_legal_last_success',
      action,
      ...fields,
      ...(detail.checkedAt === undefined ? {} : { checkedAt: detail.checkedAt }),
      ...(detail.errorCode === undefined ? {} : { errorCode: detail.errorCode }),
    });
  } catch {
    // The log line is fail-open; it never decides what the page shows.
  }
}

async function loadPublicReading<T>(input: {
  key: LegalLastSuccessKey;
  path: string;
  schema: Parameters<typeof readLegalPublicResponse<T>>[1];
  event: LegalEventFields;
  /** Whether the request names a version, so an API 404 for it means that version does not exist. */
  versionAddress: boolean;
  options: LegalLoaderOptions;
}): Promise<LegalLoadResult<T>> {
  const store = { directory: input.options.directory };
  const lastSuccess = input.options.lastSuccess ?? 'keep';
  let outcome: Awaited<ReturnType<typeof readLegalPublicResponse<T>>> = { kind: 'failed' };
  if (lastSuccess !== 'only') {
    try {
      outcome = await readLegalPublicResponse(apiUrl(input.path), input.schema, {
        fetcher: input.options.fetcher,
        timeoutMs: input.options.timeoutMs ?? LEGAL_DOCUMENT_REQUEST_TIMEOUT_MS,
      });
    } catch {
      outcome = { kind: 'failed' };
    }
  }

  if (outcome.kind === 'ok' && lastSuccess === 'none') {
    return { status: 'published', data: outcome.data };
  }
  if (outcome.kind === 'ok') {
    try {
      await writeLegalLastSuccess(
        input.key,
        outcome.data,
        (input.options.now ?? (() => new Date()))(),
        store,
      );
    } catch (error) {
      recordLegalEvent('write_failed', input.event, { errorCode: writeErrorCode(error) });
    }
    return { status: 'published', data: outcome.data };
  }

  if (outcome.kind === 'version-not-found' && input.versionAddress) {
    await removeLegalLastSuccess(input.key, store).catch(() => undefined);
    return { status: 'version-not-found' };
  }

  if (lastSuccess === 'none') return { status: 'unavailable' };
  const kept = await readLegalLastSuccess(input.key, input.schema, store).catch(() => null);
  if (!kept) return { status: 'unavailable' };
  recordLegalEvent('served', input.event, { checkedAt: kept.checkedAt });
  return { status: 'last-success', data: kept.response, checkedAt: kept.checkedAt };
}

/** `GET /api/legal/documents/:kind/page`, the version in effect without `version`, else that version. */
export async function loadLegalDocumentPage(
  kind: LegalDocumentKind,
  version: unknown,
  options: LegalLoaderOptions = {},
): Promise<LegalLoadResult<LegalDocumentPageResponse>> {
  const parsedKind = legalDocumentKindSchema.parse(kind);
  const versionKey = versionKeyOf(version);
  if (versionKey === null) return { status: 'version-not-found' };
  const query = versionKey === 'current' ? '' : `?version=${versionKey}`;
  return loadPublicReading({
    key: { endpoint: 'page', kind: parsedKind, versionKey },
    path: `/api/legal/documents/${parsedKind}/page${query}`,
    schema: legalDocumentPageResponseSchema,
    event: { endpoint: 'page', documentKind: parsedKind, versionKey },
    versionAddress: versionKey !== 'current',
    options,
  });
}

/** `GET /api/legal/documents/:kind/versions/:versionKey/comparison`. */
export async function loadLegalVersionComparison(
  kind: LegalDocumentKind,
  versionKey: unknown,
  options: LegalLoaderOptions = {},
): Promise<LegalLoadResult<LegalVersionComparison>> {
  const parsedKind = legalDocumentKindSchema.parse(kind);
  const parsedKey = versionKeyOf(versionKey);
  if (parsedKey === null || parsedKey === 'current') return { status: 'version-not-found' };
  return loadPublicReading({
    key: { endpoint: 'comparison', kind: parsedKind, versionKey: parsedKey },
    path: `/api/legal/documents/${parsedKind}/versions/${parsedKey}/comparison`,
    schema: legalVersionComparisonSchema,
    event: { endpoint: 'comparison', documentKind: parsedKind, versionKey: parsedKey },
    versionAddress: true,
    options,
  });
}

/** `GET /api/legal/revision-notices`: every kind's scheduled version, for the first-screen revision line. */
export async function loadLegalRevisionNotices(
  options: LegalLoaderOptions = {},
): Promise<LegalLoadResult<LegalRevisionNoticesResponse>> {
  return loadPublicReading({
    key: { endpoint: 'revision-notices' },
    path: '/api/legal/revision-notices',
    schema: legalRevisionNoticesResponseSchema,
    event: { endpoint: 'revision-notices', documentKind: 'all', versionKey: 'all' },
    versionAddress: false,
    options,
  });
}
