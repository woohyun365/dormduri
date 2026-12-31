'use client';

import { type LegalDocumentResponse, type LegalPendingConsent } from '@repo/legal-contract';
import { useId, useRef, useState, type ReactNode } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { Bar, LoadAnnouncement, LoadFailure, Skeleton } from '@/screens/ui/feedback';
import { Callout, ResultNote, type AuthPalette } from '@/screens/ui/form';
import { formStack } from '@/screens/ui/frame';
import { pageTitleText } from '@/screens/ui/frame/pageTitleText';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import {
  firstUncheckedConsent,
  type ReconsentChecks,
  type ReconsentDocuments,
} from '../../model/reconsent';
import { reconsentCopy, reconsentResultCopy } from '../../model/reconsentCopy';
import type { SubmitResult } from '@/screens/ui/model/submitResult';
import { AuthColumnFrame } from '../AuthColumnFrame';
import { Checkbox } from '@/screens/ui/form';
import { useFocusAfterResult, useFocusRequest } from '@/screens/ui/form/focus';
import { LegalDocumentWindow } from '../LegalDocumentWindow';
import { SubmitResultMessage } from '@/screens/ui/form/SubmitResultMessage';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';

/** The consent request: `pending` while it is recorded, `leaving` once it is and the page moves on. */
export type ReconsentSubmitState = 'idle' | 'pending' | 'leaving';
export type ReconsentLogoutState = 'idle' | 'pending' | 'failed';
export type ReconsentFocusTarget = 'result' | 'stale';

export type ReconsentScreenProps = {
  documents: ReconsentDocuments;
  checks: ReconsentChecks;
  /** A version changed since the screen read the list: the member agrees again to what is owed now (LB-R11). */
  stale: boolean;
  /** A consent that failed as a whole, with the seconds its wait has left. */
  result: SubmitResult | null;
  submit: ReconsentSubmitState;
  focus: FocusRequest<ReconsentFocusTarget> | null;
  logout: ReconsentLogoutState;
  onCheck: (versionId: string, checked: boolean) => void;
  onSubmit: () => void;
  onRetry: () => void;
  onLogout: () => void;
  palette?: AuthPalette;
};

// The reconsent gate (frame A): the documents the member owes, each one row with a box to agree, its effective date and
// its whole text to read; '동의하고 계속' looks off until every box is checked, with its reason for a screen
// reader only (as the signup's consent step), and pressed then moves the focus to the first box left. Under it the only other ways, both in
// words alone (Owner 2026-12-28): logging out, and leaving the service in danger words. Without the list
// there is nothing to agree to, so the screen stops at a way to read it again; the ways out stay.
export function ReconsentScreen({
  documents,
  checks,
  stale,
  result,
  submit,
  focus,
  logout,
  onCheck,
  onSubmit,
  onRetry,
  onLogout,
  palette = 'auto',
}: ReconsentScreenProps) {
  const copy = reconsentCopy;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const staleRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const boxRefs = useRef(new Map<string, HTMLInputElement>());
  useFocusRequest(focus, { result: resultRef, stale: staleRef });
  const reasonId = useId();
  const resultId = useId();
  const [reading, setReading] = useState<LegalDocumentResponse | null>(null);
  const pending = documents.status === 'ready' ? documents.pending : null;
  const left = pending ? firstUncheckedConsent(pending, checks) : null;
  const busy = submit !== 'idle';
  useFocusAfterResult(result !== null, busy, submitRef);
  const holding = busy || (result !== null && result.waitSeconds > 0);

  return (
    <AuthColumnFrame palette={palette}>
      <div className="flex flex-col gap-1">
        <h1
          ref={titleRef}
          tabIndex={-1}
          className={`${pageTitleText} max-w-60 text-balance focus:outline-none`}
        >
          {copy.title}
        </h1>
        <p className="text-body text-fg-quiet">{copy.description}</p>
      </div>
      <div className="flex flex-col gap-4">
        <LoadAnnouncement
          status={documents.status}
          words={{ loading: copy.loading.title, slow: copy.slow, done: copy.loaded }}
        />
        {/* The ways out stand under the documents, and how many are owed only the read tells: the room of both
            is kept from the start, so they do not move when the list comes. */}
        <div className="grid">
          <div aria-hidden="true" className="invisible col-start-1 row-start-1">
            <OwedPlaces line={() => <>&nbsp;</>} />
          </div>
          <div className="col-start-1 row-start-1 min-w-0">
            {pending ? (
              <form
                method="post"
                noValidate
                aria-busy={busy ? 'true' : undefined}
                onSubmit={(event) => {
                  event.preventDefault();
                  if (left) boxRefs.current.get(left)?.focus();
                  else if (!holding) onSubmit();
                }}
                className={formStack}
              >
                {stale ? (
                  <Callout
                    tone="caution"
                    role="alert"
                    focusRef={staleRef}
                    title={copy.stale.title}
                    detail={copy.stale.detail}
                  />
                ) : null}
                <ul className="flex flex-col">
                  {pending.map((consent) => (
                    <ConsentItem
                      key={consent.document.id}
                      consent={consent}
                      checked={checks[consent.document.id] === true}
                      disabled={busy}
                      onCheck={(checked) => onCheck(consent.document.id, checked)}
                      onView={() => setReading(consent.document)}
                      inputRef={(element) => {
                        if (element) boxRefs.current.set(consent.document.id, element);
                        else boxRefs.current.delete(consent.document.id);
                      }}
                    />
                  ))}
                </ul>
                {result ? (
                  <SubmitResultMessage
                    id={resultId}
                    result={result}
                    copy={reconsentResultCopy}
                    focusRef={resultRef}
                  />
                ) : null}
                <div className="flex flex-col gap-2">
                  <button
                    ref={submitRef}
                    type="submit"
                    aria-disabled={left || holding ? 'true' : undefined}
                    aria-describedby={left ? reasonId : result ? resultId : undefined}
                    className={tallPrimaryButton}
                  >
                    {result?.kind === 'throttled' ? (
                      <WaitLabel label={copy.submit} seconds={result.waitSeconds} />
                    ) : (
                      copy.submit
                    )}
                  </button>
                  {left ? (
                    <p id={reasonId} className="sr-only">
                      {copy.submitReason(pending.length)}
                    </p>
                  ) : null}
                </div>
                <p role="status" className="sr-only">
                  {submit === 'pending'
                    ? copy.submitting
                    : submit === 'leaving'
                      ? copy.leaving
                      : ''}
                </p>
              </form>
            ) : documents.status === 'loading' ? (
              <Skeleton>
                <OwedPlaces line={(width) => <Bar className={width} />} />
              </Skeleton>
            ) : (
              <LoadFailure
                copy={copy.loadFailed}
                onRetry={() => {
                  // The button goes away while the list loads; the title keeps the keyboard's place.
                  titleRef.current?.focus();
                  onRetry();
                }}
              />
            )}
          </div>
        </div>
        <OtherWays logout={logout} onLogout={onLogout} />
      </div>
      {reading ? <LegalDocumentWindow document={reading} onClose={() => setReading(null)} /> : null}
    </AuthColumnFrame>
  );
}

/** The documents the page keeps room for: the terms and the collection consent (the age notice is the only other kind). */
const OWED_ROOM = ['terms', 'collection'];

// The owed documents and the button under them: bars while the list is read, and the room they keep.
function OwedPlaces({ line }: { line: (width: string) => ReactNode }) {
  return (
    <div className={formStack}>
      <div className="flex flex-col">
        {OWED_ROOM.map((document) => (
          <div key={document} className="flex min-h-16 flex-col justify-center gap-0.5 py-2 pl-10">
            <p className="text-body">{line('w-44')}</p>
            <p className="text-body-sm">{line('w-32')}</p>
          </div>
        ))}
      </div>
      <div className="flex min-h-control flex-col items-center justify-center rounded-action text-body">
        {line('w-24')}
      </div>
    </div>
  );
}

// One owed document: the box with the agreement and the effective date, and '보기' (the whole text of the version agreed to).
function ConsentItem({
  consent,
  checked,
  disabled,
  onCheck,
  onView,
  inputRef,
}: {
  consent: LegalPendingConsent;
  checked: boolean;
  disabled: boolean;
  onCheck: (checked: boolean) => void;
  onView: () => void;
  inputRef: (element: HTMLInputElement | null) => void;
}) {
  const copy = reconsentCopy;
  const { document } = consent;
  return (
    <li className="flex items-center justify-between gap-3 large-text:flex-wrap">
      <Checkbox
        look="round"
        label={copy.agree(document.title)}
        hint={copy.appliesFrom(formatLegalDate(document.effectiveAt))}
        checked={checked}
        disabled={disabled}
        onChange={onCheck}
        inputRef={inputRef}
      />
      <button
        type="button"
        onClick={onView}
        className={`${wordButton} -mr-3 ml-auto shrink-0 text-fg-quiet`}
      >
        {copy.view}
        <span className="sr-only"> ({document.title})</span>
      </button>
    </li>
  );
}

const wordButton =
  'inline-flex min-h-target-primary items-center rounded-control px-3 text-body-sm font-semibold focus-visible:focus-ring';

// The ways not to agree. Logging out takes no second press while it runs but keeps the focus; a logout
// that failed says so over the two and keeps the button for another try. Leaving goes to the account deletion screen,
// which the gate lets a member who owes reconsent open (AU-R156).
function OtherWays({ logout, onLogout }: { logout: ReconsentLogoutState; onLogout: () => void }) {
  const copy = reconsentCopy;
  const pending = logout === 'pending';
  return (
    <div className="flex flex-col gap-2">
      {logout === 'failed' ? (
        <ResultNote
          tone="danger"
          title={copy.logoutFailed.title}
          detail={copy.logoutFailed.detail}
        />
      ) : null}
      <div className="flex justify-center gap-1">
        <button
          type="button"
          onClick={pending ? undefined : onLogout}
          aria-disabled={pending ? 'true' : undefined}
          className={`${wordButton} text-fg-quiet`}
        >
          {copy.logout}
        </button>
        <a href={accountPaths.delete} className={`${wordButton} text-fg-danger`}>
          {copy.withdraw}
        </a>
      </div>
      <p role="status" className="sr-only">
        {pending ? copy.loggingOut : ''}
      </p>
    </div>
  );
}
