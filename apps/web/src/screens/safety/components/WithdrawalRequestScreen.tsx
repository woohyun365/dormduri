'use client';

import type { AccountRestriction } from '@repo/account-contract';
import { useId, useRef, useState } from 'react';
import { tallDangerButton } from '@/screens/ui/controls/buttons';
import { LoadStatus } from '@/screens/ui/feedback';
import { Callout, Checkbox, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { FactRows } from '@/screens/ui/list';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { RestrictedPage, type RestrictedBar } from '@/screens/ui/nav';
import { restrictedCopy, withdrawalCopy as copy } from '../model/restrictedCopy';

/** Sending the request: not sent, running, over the limit until a time, or failed. */
export type WithdrawalSubmit =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'limited'; readonly until: string }
  | { readonly status: 'failed' }
  | { readonly status: 'network' };

const row = (key: keyof typeof copy.facts) => ({
  name: copy.factNames[key],
  fact: copy.facts[key],
});

// What happens after the request. Signing up again differs by the restriction, so until it is known its line is blank and
// only keeps the place; the shorter of the two texts stands for it.
function Facts({ restriction }: { restriction: AccountRestriction['status'] | null }) {
  return (
    <FactRows
      rows={[
        row('review'),
        row('identity'),
        row('records'),
        {
          name: copy.factNames.signUpAgain,
          fact: restriction === 'BANNED' ? copy.banned : copy.suspended,
          blank: restriction === null,
        },
        row('rejoin'),
      ]}
    />
  );
}

// Asking the operators to delete a suspended or banned account (/restricted/withdrawal), in the lines of leaving by oneself
// (Owner 2026-12-30): what happens, what the restriction keeps doing afterwards, and under a thin line one box before the
// button. It is sent as an inquiry of the personal data
// kind, which the operators act on (docs/policies/incident-enforcement.md IE-R8). Sending is never held: without the box
// the reason stands under it and the box takes the focus. What the restriction keeps doing differs for a banned member,
// so until it is known that line and the box are not there, and a box ticked under one restriction's words does not count
// for the other's.
export function WithdrawalRequestScreen({
  restriction,
  bar,
  submit = { status: 'idle' },
  focus = null,
  onSubmit,
  startChecked = false,
  palette = 'auto',
}: {
  /** The member's restriction; none until the session says it. */
  restriction: AccountRestriction['status'] | null;
  bar: RestrictedBar;
  submit?: WithdrawalSubmit;
  focus?: FocusRequest<'result'> | null;
  onSubmit?: () => void;
  /** A story's box, already on. */
  startChecked?: boolean;
  palette?: AuthPalette;
}) {
  const [agreedTo, setAgreedTo] = useState(startChecked ? restriction : null);
  const [missing, setMissing] = useState(false);
  const boxRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const missingId = useId();
  useFocusRequest(focus, { result: resultRef });
  const pending = submit.status === 'pending';

  const checked = agreedTo === restriction;

  function send() {
    if (pending) return;
    if (!checked) {
      setMissing(true);
      boxRef.current?.focus();
      return;
    }
    onSubmit?.();
  }

  return (
    <RestrictedPage bar={bar} layout="column" palette={palette} title={copy.title}>
      <LoadStatus status={restriction === null ? 'loading' : 'ready'} copy={restrictedCopy.load} />
      {restriction === null ? (
        <Facts restriction={null} />
      ) : (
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
          <Facts restriction={restriction} />
          <div className="flex flex-col gap-4 border-t border-stroke-subtle pt-6">
            <div className="flex flex-col gap-2">
              <Checkbox
                look="plain"
                label={copy.agree}
                checked={checked}
                onChange={(on) => {
                  setAgreedTo(on ? restriction : null);
                  setMissing(false);
                }}
                describedBy={missing ? missingId : undefined}
                inputRef={boxRef}
              />
              {missing ? <FormMessage id={missingId}>{copy.agreeMissing}</FormMessage> : null}
            </div>
            <button
              type="submit"
              aria-disabled={pending || !checked ? 'true' : undefined}
              className={`${tallDangerButton} max-w-110`}
            >
              {pending ? copy.submitting : copy.submit}
            </button>
          </div>
        </form>
      )}
    </RestrictedPage>
  );
}
