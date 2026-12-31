/**
 * Runs `operation` for at most `timeoutMs`. When the limit passes first, the call ends with the error of `onTimeout` and
 * the signal is aborted. An operation that hands the signal to its client is cut off there; one that ignores it runs on
 * unseen. The time limit error comes first, so the caller never reads the abort as a failure of the operation.
 */
export async function runWithTimeLimit<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  limit: { timeoutMs: number; onTimeout: () => Error },
): Promise<T> {
  const controller = new AbortController();
  let timeout: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => {
          reject(limit.onTimeout());
          controller.abort();
        }, limit.timeoutMs);
        timeout.unref?.();
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}
