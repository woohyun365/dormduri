import { useId } from 'react';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import { ResultNote } from '@/screens/ui/form';
import { QuestionDialog, useBackDismiss } from '@/screens/ui/overlay';
import {
  withdrawalCancelCopy as copy,
  type WithdrawalCancelState,
} from '../model/withdrawalCancel';

export type WithdrawalCancel = {
  readonly state: WithdrawalCancelState;
  readonly onAsk?: () => void;
  readonly onConfirm?: () => void;
  readonly onDismiss?: () => void;
};

// Taking a withdrawal request back until the operators run it, at the end of its inquiry (Owner 2026-12-31): a button that
// asks once more in a window, and right over the button why it did not work. The window gives the focus back to the button.
export function WithdrawalCancelPart({ cancel }: { cancel: WithdrawalCancel }) {
  const resultId = useId();
  const { state } = cancel;
  const refused = state === 'executed' || state === 'failed' ? copy[state] : null;
  return (
    <div className="flex flex-col gap-3 border-t border-stroke-subtle pt-5">
      {refused ? (
        <ResultNote id={resultId} tone="danger" title={refused.title} detail={refused.detail} />
      ) : null}
      <button
        type="button"
        onClick={cancel.onAsk}
        aria-describedby={refused ? resultId : undefined}
        className={`${secondaryButton} w-full sm:w-auto sm:self-start`}
      >
        {copy.action}
      </button>
      {state === 'asking' || state === 'pending' ? <CancelDialog cancel={cancel} /> : null}
    </div>
  );
}

function CancelDialog({ cancel }: { cancel: WithdrawalCancel }) {
  const pending = cancel.state === 'pending';
  const dismiss = () => (pending ? undefined : cancel.onDismiss?.());
  useBackDismiss(dismiss);
  return (
    <QuestionDialog
      title={copy.confirm.title}
      description={copy.confirm.detail}
      cancel={copy.confirm.dismiss}
      confirm={copy.confirm.submit}
      running={pending ? copy.running : null}
      onCancel={dismiss}
      onConfirm={() => cancel.onConfirm?.()}
    />
  );
}
