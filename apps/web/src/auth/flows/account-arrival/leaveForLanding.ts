// After logging out, leave for the landing page with a full load, so no signed-in state stays in memory. A
// module of its own so a test can watch the leaving (jsdom's location cannot be replaced).
export function leaveForLanding() {
  window.location.replace('/');
}
