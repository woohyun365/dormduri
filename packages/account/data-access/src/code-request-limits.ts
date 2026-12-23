/**
 * How many codes one address may request for one purpose. Both APIs read these defaults: the user API refuses by them
 * and the backoffice shows how close an address is.
 */
export const CODE_REQUEST_BACKSTOP_WINDOW_SECONDS = 60 * 10;

export function defaultCodeRequestBackstopLimit(isProduction: boolean): number {
  return isProduction ? 5 : 20;
}
