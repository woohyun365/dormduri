import type { AccountRefusal, AccountResult } from '@/auth/api';
import { NotConnected, untilConnected } from './untilConnected';

const UNREACHED_CODES = new Set([
  'AUTH_SESSION_UNAVAILABLE',
  'BFF_UPSTREAM_ABORTED',
  'BFF_UPSTREAM_NETWORK_ERROR',
  'BFF_UPSTREAM_TIMEOUT',
]);

/**
 * Whether nobody answered for the service: the BFF did not reach it, or a 503 without a code came from the server before the
 * BFF. The same for a page as a call that did not reach the BFF; what the service itself refuses is not.
 */
function isUnreached({ status, code }: AccountRefusal): boolean {
  if (code === undefined) return status === 503;
  // The BFF's two ways to the service share this code: 502 is a service that was not reached (app/api/_bff/forward.ts),
  // 503 one that answered with a failure of its own (app/api/_bff/auth/auth-forward.ts).
  return code === 'BFF_UPSTREAM_UNAVAILABLE' ? status === 502 : UNREACHED_CODES.has(code);
}

/**
 * What a page reads by itself, asked again behind the page until the service answers, a refusal included. It rejects only
 * once `signal` is aborted. Never for a call that changes something.
 */
export function readUntilReached<T>(
  read: (signal: AbortSignal) => Promise<AccountResult<T>>,
  { signal, onFailure }: { signal: AbortSignal; onFailure?: () => void },
): Promise<AccountResult<T>> {
  return untilConnected(
    async () => {
      const answer = await read(signal);
      if (!answer.ok && isUnreached(answer))
        throw new NotConnected({ seconds: answer.closedSeconds });
      return answer;
    },
    { signal, onFailure },
  );
}
