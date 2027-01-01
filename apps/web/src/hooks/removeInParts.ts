import type { AccountRefusal, AccountResult } from '@/auth/api';

/**
 * Deletes as many rows as were picked, `most` in a call and a call at a time. It stops at the first that fails: `removed` is
 * what was deleted until then, and `refusal` what the service answered, if it did.
 */
export async function removeInParts(
  ids: readonly string[],
  most: number,
  remove: (part: readonly string[]) => Promise<AccountResult<unknown>>,
): Promise<{ readonly removed: readonly string[]; readonly refusal?: AccountRefusal }> {
  for (let at = 0; at < ids.length; at += most) {
    const answer = await remove(ids.slice(at, at + most)).catch(() => null);
    if (!answer?.ok) return { removed: ids.slice(0, at), ...(answer ? { refusal: answer } : {}) };
  }
  return { removed: ids };
}
