/** Where a shown document came from: the API's published version, or this Web's last success of the request. */
export type LegalDocumentSource =
  { readonly kind: 'published' } | { readonly kind: 'last-success'; readonly checkedAt: string };

/**
 * A public reading load: the API's published version (a database or an in-memory answer), the last response
 * this Web saved for the same request, a version address the API does not have, or nothing to show.
 */
export type LegalLoadResult<T> =
  | { readonly status: 'published'; readonly data: T }
  | { readonly status: 'last-success'; readonly data: T; readonly checkedAt: string }
  | { readonly status: 'version-not-found' }
  | { readonly status: 'unavailable' };
