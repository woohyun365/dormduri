/** What a log line may say of an error: its class name, never its message, which can carry a value of the request. */
export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}
