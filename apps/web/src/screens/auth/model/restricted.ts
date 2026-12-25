import { servicePaths } from '../../ui/model/servicePaths';

// A suspended or banned member's session reaches only the restriction's own page and what it leads to
// (docs/policies/authentication.md AU-R164). The API decides what the session may read; this decides which page opens,
// so that every other address, an address the login comes back to included, opens the restriction's page.

export const RESTRICTED_PATH = servicePaths.restricted;

// The help center with the member's inquiries, the notices and the restriction's own pages, each with everything under it.
const OPEN_ROOTS = [RESTRICTED_PATH, servicePaths.support, servicePaths.notices] as const;
// One measure's page, where another measure in force and the record an appeal is about open. Its list stays closed.
const MEASURE_ROOT = `${servicePaths.records}/measures/`;

/** Whether a restricted member may be on the page of this address (its query does not matter). */
export function isOpenWhileRestricted(address: string): boolean {
  const [path = ''] = address.split('?');
  if (path.startsWith(MEASURE_ROOT)) return /^[^/]+$/.test(path.slice(MEASURE_ROOT.length));
  return OPEN_ROOTS.some((root) => path === root || path.startsWith(`${root}/`));
}

/** Where a restricted member goes instead of `target`: there when it is open to them, the restriction's page otherwise. */
export function restrictedTargetFor(target: string): string {
  return isOpenWhileRestricted(target) ? target : RESTRICTED_PATH;
}
