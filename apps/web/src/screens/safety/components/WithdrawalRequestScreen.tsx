'use client';

import { useId, useRef, useState } from 'react';
import { tallDangerButton } from '@/screens/ui/controls/buttons';
import { Callout, Checkbox, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { FactRows } from '@/screens/ui/list';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { RestrictedPage, type RestrictedBar } from '@/screens/ui/nav';
import { withdrawalCopy as copy } from '../model/restrictedCopy';

/** Sending the request: not sent, running, over the limit until a time, or failed. */
export type WithdrawalSubmit =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'limited'; readonly until: string }
  | { readonly status: 'failed' }
  | { readonly status: 'network' };

const facts = (['review', 'identity', 'records', 'signUpAgain', 'rejoin'] as const).map((key) => ({
  name: copy.factNames[key],
  fact: copy.facts[key],
}));

// Asking the operators to delete a suspended or banned account (/restricted/withdrawal), in the lines of leaving by oneself
// (Owner 2026-12-30): what happens, what the restriction keeps doing afterwards, and under a thin line one box before the
// button. It is sent as an inquiry of the personal data kind, which the operators act on
// (docs/policies/incident-enforcement.md IE-R8). The button is off until the box is ticked, and no words on the screen say
// why (Owner 2026-12-31): the reason is for a screen reader, and pressed then the button moves the focus to the box. The
// words are the same for every restriction, so the page stands whole from the start (Owner 2026-12-31).
export function WithdrawalRequestScreen({
  bar,
  submit = { status: 'idle' },
  focus = null,
  onSubmit,
  startChecked = false,
  palette = 'auto',
}: {
  bar: RestrictedBar;
  submit?: WithdrawalSubmit;
  focus?: FocusRequest<'result'> | null;
  onSubmit?: () => void;
  /** A story's box, already on. */
  startChecked?: boolean;
  palette?: AuthPalette;
}) {
  const [checked, setChecked] = useState(startChecked);
  const boxRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const reasonId = useId();
  useFocusRequest(focus, { result: resultRef });
  const pending = submit.status === 'pending';

  function send() {
    if (pending) return;
    if (checked) onSubmit?.();
    else boxRef.current?.focus();
  }

  return (
    <RestrictedPage bar={bar} layout="column" palette={palette} title={copy.title}>
      <form
        noValidate
        aria-busy={pending ? 'true' : undefined}
        className="flex flex-col gap-7"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        {submit.status === 'limited' ? (
          <Callout
            tone="caution"
            role="alert"
            focusRef={resultRef}
            title={copy.limited.title}
            detail={copy.limited.detail(submit.until)}
          />
        ) : submit.status === 'failed' || submit.status === 'network' ? (
          <FormMessage focusRef={resultRef} detail={copy[submit.status].detail}>
            {copy[submit.status].title}
          </FormMessage>
        ) : null}
        <FactRows rows={facts} />
        <div className="flex flex-col gap-4 border-t border-stroke-subtle pt-6">
          <Checkbox
            look="plain"
            label={copy.agree}
            checked={checked}
            onChange={setChecked}
            inputRef={boxRef}
          />
          <button
            type="submit"
            aria-disabled={pending || !checked ? 'true' : undefined}
            aria-describedby={checked ? undefined : reasonId}
            className={`${tallDangerButton} max-w-110`}
          >
            {pending ? copy.submitting : copy.submit}
          </button>
          {checked ? null : (
            <p id={reasonId} className="sr-only">
              {copy.agreeReason}
            </p>
          )}
        </div>
      </form>
    </RestrictedPage>
  );
}
