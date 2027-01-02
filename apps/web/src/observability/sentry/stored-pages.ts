/**
 * The pages the ingress draws once and gives to every visitor for a few seconds
 * (infra/user-host/ingress/snippets/reuse-page.conf; its config test compares the two lists).
 */
export const STORED_PAGES: readonly string[] = ['/', '/privacy', '/terms'];

/**
 * The HTML of a server-drawn page names the trace of the request that drew it, and the browser SDK continues that trace.
 * On a stored page that request was another visitor's, and a trace number joins the records of one request only
 * (OO-R11). So these pages drop the tags before the SDK reads them, and each visit begins a trace of its own.
 */
export function dropStoredPageTrace(): void {
  if (typeof document === 'undefined' || !STORED_PAGES.includes(window.location.pathname)) return;
  for (const tag of document.querySelectorAll('meta[name="sentry-trace"], meta[name="baggage"]')) {
    tag.remove();
  }
}
