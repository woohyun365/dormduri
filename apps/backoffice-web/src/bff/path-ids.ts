/** The id shapes a page or a BFF route puts in an API path; anything else names nothing there. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
// A UUID or a word id: legal versions of the development seed (kind-date) and the first FAQ articles, which came with a
// migration (backoffice-api).
const WORD_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,127}$/u;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function isWordId(value: string): boolean {
  return WORD_ID_PATTERN.test(value);
}
