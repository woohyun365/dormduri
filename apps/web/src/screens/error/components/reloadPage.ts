// The full reload both error screens offer: the browser fetches the page and its code again, which also mends
// an error from the server and a page still on code that a later release replaced (React's reset only draws
// the segment again on the client). A function of its own so tests can stand in for it: jsdom does not navigate.
export function reloadPage() {
  window.location.reload();
}
