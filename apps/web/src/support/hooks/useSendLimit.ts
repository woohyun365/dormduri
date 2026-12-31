import { useState } from 'react';
import { useAuthCountdown } from '@/auth/hooks';
import { formatWaitEnd } from '@/screens/support';

/**
 * The limit on what a member sends to the operators, an inquiry or a request to withdraw: when it ends in words, and
 * `held` as long as it lasts, so the button is off until then and on again without opening the page anew. Once it is over
 * there is no limit to tell. A device whose clock runs ahead reads that time as past: the words stay and the button is on.
 */
export function useSendLimit() {
  const [limit, setLimit] = useState<{ until: string; held: boolean } | null>(null);
  const { isActive, start, stop } = useAuthCountdown();

  function begin(retryAt: string) {
    const seconds = Math.ceil((new Date(retryAt).getTime() - Date.now()) / 1000);
    if (seconds > 0) start(seconds);
    else stop();
    setLimit({ until: formatWaitEnd(retryAt, new Date()), held: seconds > 0 });
  }

  function clear() {
    stop();
    setLimit(null);
  }

  return { limit, over: limit !== null && limit.held && !isActive, begin, clear };
}
