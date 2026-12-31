'use client';

import { useId, useRef, useState } from 'react';
import { tallDangerButton } from '@/screens/ui/controls/buttons';
import { Checkbox, FormField, ResultNote, type AuthPalette } from '@/screens/ui/form';
import { useFocusAfterResult, useFocusRequest } from '@/screens/ui/form/focus';
import { FactRows } from '@/screens/ui/list';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { RestrictedPage, type RestrictedBar } from '@/screens/ui/nav';
import { withdrawalCopy as copy } from '../model/restrictedCopy';

/** Sending the request: not sent, running, over the limit until a time (`held`: that time is still to come), or failed. */
export type WithdrawalSubmit =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'limited'; readonly until: string; readonly held: boolean }
  | { readonly status: 'failed' }
  | { readonly status: 'network' };

/** Where the focus goes once an answer came. */
export type WithdrawalFocusTarget = 'password' | 'result';

const facts = (['review', 'identity', 'chats', 'records', 'signUpAgain', 'rejoin'] as const).map(
  (key) => ({
    name: copy.factNames[key],
    fact: copy.facts[key],
  }),
);

// Asking the operators to delete a suspended or banned account (/restricted/withdrawal), in the lines of leaving by oneself
// (Owner 2026-12-30): what happens, what the restriction keeps doing afterwards, and under a thin line one box and the
// password again before the button. It is sent as an inquiry of the personal data kind, which the operators act on
// (docs/policies/incident-enforcement.md IE-R8). A wrong password says so at the field. The button is off until the box is ticked, and no words on the screen say
// why (Owner 2026-12-31): the reason is for a screen reader, and pressed then the button moves the focus to the box. Why
// the request was not sent stands between the field and the button, which is off as long as a limit lasts and takes the focus
// from the words that leave with it. The words are the same for every restriction, so the page stands whole from the start
// (Owner 2026-12-31).
export function WithdrawalRequestScreen({
  bar,
  password = '',
  error,
  submit = { status: 'idle' },
  focus = null,
  onChange,
  onSubmit,
  startChecked = false,
  palette = 'auto',
}: {
  bar: RestrictedBar;
  password?: string;
  /** What is wrong with the password, said at its field. */
  error?: string;
  submit?: WithdrawalSubmit;
  focus?: FocusRequest<WithdrawalFocusTarget> | null;
  onChange?: (password: string) => void;
  onSubmit?: () => void;
  /** A story's box, already on. */
  startChecked?: boolean;
  palette?: AuthPalette;
}) {
  const [checked, setChecked] = useState(startChecked);
  const boxRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const reasonId = useId();
  const resultId = useId();
  useFocusRequest(focus, { password: passwordRef, result: resultRef });
  const pending = submit.status === 'pending';
  const held = submit.status === 'limited' && submit.held;
  const said = submit.status !== 'idle' && !pending;
  useFocusAfterResult(said, pending, submitRef);

  function send() {
    if (pending) return;
    if (!checked) boxRef.current?.focus();
    else if (held) resultRef.current?.focus();
    else onSubmit?.();
  }

  return (
    <RestrictedPage bar={bar} layout="column" palette={palette} title={copy.title}>
      <form
        method="post"
        noValidate
        aria-busy={pending ? 'true' : undefined}
        className="flex flex-col gap-7"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <FactRows rows={facts} />
        <div className="flex flex-col gap-4 border-t border-stroke-subtle pt-6">
          <Checkbox
            look="plain"
            label={copy.agree}
            checked={checked}
            onChange={setChecked}
            disabled={pending}
            inputRef={boxRef}
          />
          <div className="max-w-110">
            <FormField
              label={copy.passwordLabel}
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(value) => onChange?.(value)}
              error={error}
              disabled={pending}
              inputRef={passwordRef}
              look="tall"
            />
          </div>
          {submit.status === 'limited' ? (
            <ResultNote
              id={resultId}
              tone="caution"
              focusRef={resultRef}
              title={copy.limited.title}
              detail={copy.limited.detail(submit.until)}
            />
          ) : submit.status === 'failed' || submit.status === 'network' ? (
            <ResultNote
              id={resultId}
              tone="danger"
              focusRef={resultRef}
              title={copy[submit.status].title}
              detail={copy[submit.status].detail}
            />
          ) : null}
          <button
            ref={submitRef}
            type="submit"
            aria-disabled={pending || held || !checked ? 'true' : undefined}
            aria-describedby={!checked ? reasonId : said ? resultId : undefined}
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
