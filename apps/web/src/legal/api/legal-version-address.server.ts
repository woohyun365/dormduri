import { LegalDocumentKind } from '@repo/legal-contract';
import { loadLegalDocumentPage, type LegalLoaderOptions } from './legal-document.server';

// A version address (`/terms?version=…`, `/privacy?version=…`) whose version does not exist answers 404 with the
// version-not-found page in its server HTML (#1018). Next renders a page's notFound() as an empty error shell whose
// page arrives only after hydration, so Proxy checks the version before the page renders and marks the request with
// what it found: the page draws the version-not-found page for a missing version, and answers from its kept copy
// without waiting for the API again when the API did not answer the check (Owner 2026-12-05).

/** The request header Proxy sets on a version address it checked; Proxy drops a request's own copy on each legal route. */
export const LEGAL_VERSION_CHECK_HEADER = 'x-dormduri-legal-version-check';

/**
 * What Proxy found: `missing` (a malformed value, or the API 404 for that version), `published` (the API answered that
 * version) or `unanswered` (no answer within the limit, no connection, an error status, another 404, a body outside the
 * contract). Proxy marks `missing` and `unanswered`; the page reads a `published` version itself.
 */
export type LegalVersionCheck = 'missing' | 'published' | 'unanswered';

/**
 * How long Proxy waits for the API: longer than the API database read limit (1.5 s), after which the API answers from
 * its in-memory versions, and shorter than the page's own read (3 s). After a check the API did not answer the page
 * does not wait for the API again, so a stalled API holds a version address about 2 s.
 */
export const LEGAL_VERSION_CHECK_TIMEOUT_MS = 2_000;

const ROUTE_KINDS: Readonly<Record<string, LegalDocumentKind>> = {
  '/terms': LegalDocumentKind.TERMS_OF_SERVICE,
  '/privacy': LegalDocumentKind.PRIVACY_POLICY,
};

/** The document a legal route shows, or null for any other path. */
export function legalVersionAddressKind(pathname: string): LegalDocumentKind | null {
  return ROUTE_KINDS[pathname] ?? null;
}

/**
 * Checks the version an address names: a malformed value without asking the API, else the page read the page itself
 * makes, keeping and serving no copy. Like that read, the API 404 for the version deletes that version's kept copy:
 * the page then draws the version-not-found page without reading, so this check is what removes a withdrawn version's
 * copy on a version address.
 */
export async function checkLegalVersion(
  kind: LegalDocumentKind,
  version: string | readonly string[],
  options: Pick<LegalLoaderOptions, 'fetcher' | 'directory'> = {},
): Promise<LegalVersionCheck> {
  const result = await loadLegalDocumentPage(kind, version, {
    ...options,
    lastSuccess: 'none',
    timeoutMs: LEGAL_VERSION_CHECK_TIMEOUT_MS,
  });
  if (result.status === 'version-not-found') return 'missing';
  return result.status === 'published' ? 'published' : 'unanswered';
}
