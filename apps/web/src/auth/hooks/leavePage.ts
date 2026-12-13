// Leaving a signed-in page with a full load, so no signed-in state stays in memory: for the landing page after logging
// out or leaving the service, for the password reset after logging out from the password change. A module of its own
// so a test can watch the leaving (jsdom's location cannot be replaced).
export function leaveForLanding() {
  window.location.replace('/');
}

export function leaveFor(path: string) {
  window.location.replace(path);
}
