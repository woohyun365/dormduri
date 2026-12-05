import { LegalDocumentKind } from '@repo/legal-contract';
import { loadLegalDocumentPage, type LegalLoaderOptions } from './legal-document.server';

// A version address (`/terms?version=…`, `/privacy?version=…`) whose version does not exist answers 404 with the
// version-not-found page in its server HTML (#1018). Next renders a page's notFound() as an empty error shell whose
// page arrives only after hydration, so Proxy asks the API before the page renders: it answers 404 itself and marks
// the request, and the page draws the version-not-found page for the mark. A check that does not finish leaves the
// answer to the page, whose own notFound() still answers 404.

/** The request header Proxy sets for a version address it found missing; a request's own copy is dropped. */
export const LEGAL_VERSION_NOT_FOUND_HEADER = 'x-dormduri-legal-version-not-found';

/**
 * How long Proxy waits for the API, shorter than the page's own read (3 s) because the page reads again after it.
 * Longer than the API database read limit (1.5 s), after which the API answers from its in-memory versions.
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
 * Whether the version the address names does not exist: a malformed value without asking the API, else the API 404
 * for that version. It keeps no copy (the page keeps its own) and answers false for anything else.
 */
export async function isMissingLegalVersion(
  kind: LegalDocumentKind,
  version: string | readonly string[],
  options: Pick<LegalLoaderOptions, 'fetcher' | 'directory'> = {},
): Promise<boolean> {
  const result = await loadLegalDocumentPage(kind, version, {
    ...options,
    lastSuccess: 'none',
    timeoutMs: LEGAL_VERSION_CHECK_TIMEOUT_MS,
  });
  return result.status === 'version-not-found';
}
