/**
 * How many codes one address may request for one purpose. The backoffice shows how close an address is by these defaults;
 * the user API refuses by the same values in its auth.config.ts, and auth.config.spec.ts there keeps the two equal.
 */
export const CODE_REQUEST_BACKSTOP_WINDOW_SECONDS = 60 * 10;

export function defaultCodeRequestBackstopLimit(isProduction: boolean): number {
  return isProduction ? 5 : 20;
}
