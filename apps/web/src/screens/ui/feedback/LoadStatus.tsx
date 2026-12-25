'use client';

import { primaryButton } from '../controls/buttons';
import { Callout, FormMessage } from '../form';
import { useFocusPageTitle } from '../frame/pageTitle';
import type { LoadCopy } from '../model/loadCopy';
import type { LoadPhase } from '../model/loadState';

// A read that has not given its list (the devices screen's states, shared): a status box while it runs and when it
// runs long, a failure with the way to read again. The retry button goes away while the read runs, so the keyboard
// goes to the page's title.
export function LoadStatus({
  phase,
  copy,
  onRetry,
}: {
  phase: LoadPhase;
  copy: LoadCopy;
  onRetry?: () => void;
}) {
  const focusTitle = useFocusPageTitle();
  if (phase === 'unavailable') {
    return (
      <div className="flex flex-col gap-4">
        <FormMessage detail={copy.failed.detail}>{copy.failed.title}</FormMessage>
        <div className="w-full sm:w-auto sm:self-start">
          <button
            type="button"
            onClick={() => {
              focusTitle();
              onRetry?.();
            }}
            className={`${primaryButton} px-6`}
          >
            {copy.failed.retry}
          </button>
        </div>
      </div>
    );
  }
  return phase === 'slow' ? (
    <Callout tone="info" role="status" title={copy.slow.title} detail={copy.slow.detail} />
  ) : (
    <Callout tone="info" role="status" title={copy.loading.title} />
  );
}
