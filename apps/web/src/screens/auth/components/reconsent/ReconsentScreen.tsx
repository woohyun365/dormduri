'use client';

import { type LegalDocumentResponse, type LegalPendingConsent } from '@repo/legal-contract';
import { useId, useRef, useState, type ReactNode } from 'react';
import { primaryButton, secondaryButton } from '@/screens/ui/controls';
import { Bar, LoadAnnouncement, ReadPlaces, Skeleton } from '@/screens/ui/feedback';
import { Callout, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { FormColumn, formStack } from '@/screens/ui/frame';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { isReading } from '@/screens/ui/model/loadState';
import {
  firstUncheckedConsent,
  type ReconsentChecks,
  type ReconsentDocuments,
} from '../../model/reconsent';
import { reconsentCopy, reconsentResultCopy } from '../../model/reconsentCopy';
import type { SubmitResult } from '@/screens/ui/model/submitResult';
import { AuthCardFrame } from '../AuthCardFrame';
import { Checkbox } from '@/screens/ui/form';
import { dangerSecondaryButton } from '../dangerSecondaryButton';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { LegalDocumentWindow } from '../LegalDocumentWindow';
import { SubmitResultMessage } from '@/screens/ui/form/SubmitResultMessage';
import { textLink } from '../textLink';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';

const item = 'flex flex-col gap-3 rounded-control border border-stroke-subtle bg-layer-default p-4';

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

// The reconsent gate (frame A): the documents the member owes, each with its effective date, its whole
// text and a box to agree; '동의하고 계속' looks off with its reason under it until every box is checked (as the
// signup's consent step), and pressed then moves the focus to the first box left. Under a rule the only other ways:
// logging out, and leaving the service in danger words and edge at the same size (Owner 2026-12-09). Without the list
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
  const boxRefs = useRef(new Map<string, HTMLInputElement>());
  useFocusRequest(focus, { result: resultRef, stale: staleRef });
  const reasonId = useId();
  const resultId = useId();
  const [reading, setReading] = useState<LegalDocumentResponse | null>(null);
  const pending = documents.status === 'ready' ? documents.pending : null;
  const left = pending ? firstUncheckedConsent(pending, checks) : null;
  const busy = submit !== 'idle';
  const holding = busy || (result !== null && result.waitSeconds > 0);

  return (
    <AuthCardFrame palette={palette}>
      <FormColumn
        titleRef={titleRef}
        title={copy.title}
        description={copy.description}
        invite={<OtherWays logout={logout} onLogout={onLogout} />}
      >
        <LoadAnnouncement
          status={documents.status}
          words={{ loading: copy.loading.title, done: copy.loaded }}
        />
        {/* The ways out stand under the documents, and how many are owed only the read tells: the room of both
            is kept from the start, so neither they nor the card move when the list comes. */}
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
                <ul className="flex flex-col gap-3">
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
                    type="submit"
                    aria-disabled={left || holding ? 'true' : undefined}
                    aria-describedby={left ? reasonId : result ? resultId : undefined}
                    className={primaryButton}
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
            ) : isReading(documents.status) ? (
              <ReadPlaces status={documents.status} slow={copy.slow}>
                <Skeleton>
                  <OwedPlaces line={(width) => <Bar className={width} />} />
                </Skeleton>
              </ReadPlaces>
            ) : (
              <div className={formStack}>
                <FormMessage detail={copy.loadFailed.detail}>{copy.loadFailed.title}</FormMessage>
                <button
                  type="button"
                  onClick={() => {
                    // The button goes away while the list loads; the title keeps the keyboard's place.
                    titleRef.current?.focus();
                    onRetry();
                  }}
                  className={primaryButton}
                >
                  {copy.loadFailed.retry}
                </button>
              </div>
            )}
          </div>
        </div>
      </FormColumn>
      {reading ? <LegalDocumentWindow document={reading} onClose={() => setReading(null)} /> : null}
    </AuthCardFrame>
  );
}

/** The documents the page keeps room for: the terms and the collection consent (the age notice is the only other kind). */
const OWED_ROOM = ['terms', 'collection'];

// The owed documents and the button under them: bars while the list is read, and the room they keep.
function OwedPlaces({ line }: { line: (width: string) => ReactNode }) {
  return (
    <div className={formStack}>
      <div className="flex flex-col gap-3">
        {OWED_ROOM.map((document) => (
          <div key={document} className={item}>
            <div className="flex flex-col gap-1">
              <p className="text-body">{line('w-32')}</p>
              <p className="text-label">{line('w-24')}</p>
            </div>
            <div className="flex min-h-target-min flex-col justify-center text-body-sm">
              {line('w-44')}
            </div>
          </div>
        ))}
      </div>
      <div className="flex min-h-target-primary flex-col items-center justify-center rounded-control border border-stroke-subtle text-body">
        {line('w-24')}
      </div>
    </div>
  );
}

// One owed document: its name and effective date with '내용 보기' (the whole text of the version agreed to), and the box.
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
  const dateId = useId();
  return (
    <li className={item}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-body font-medium">{document.title}</p>
          <p id={dateId} className="text-label text-fg-muted">
            {copy.appliesFrom(formatLegalDate(document.effectiveAt))}
          </p>
        </div>
        <button type="button" onClick={onView} className={`${textLink} shrink-0 text-body-sm`}>
          {copy.view}
          <span className="sr-only"> ({document.title})</span>
        </button>
      </div>
      <Checkbox
        label={copy.agree(document.title)}
        checked={checked}
        disabled={disabled}
        onChange={onCheck}
        describedBy={dateId}
        inputRef={inputRef}
      />
    </li>
  );
}

// Under the rule: the ways not to agree. Logging out takes no second press while it runs but keeps the focus; a logout
// that failed says so over the two and keeps the button for another try. Leaving goes to the account deletion screen,
// which the gate lets a member who owes reconsent open (AU-R156).
function OtherWays({ logout, onLogout }: { logout: ReconsentLogoutState; onLogout: () => void }) {
  const copy = reconsentCopy;
  const pending = logout === 'pending';
  return (
    <div className="flex flex-col gap-2">
      {logout === 'failed' ? <FormMessage>{copy.logoutFailed}</FormMessage> : null}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={pending ? undefined : onLogout}
          aria-disabled={pending ? 'true' : undefined}
          className={`${secondaryButton} flex-1`}
        >
          {copy.logout}
        </button>
        <a href={accountPaths.delete} className={`${dangerSecondaryButton} flex-1`}>
          {copy.withdraw}
        </a>
      </div>
      <p role="status" className="sr-only">
        {pending ? copy.loggingOut : ''}
      </p>
    </div>
  );
}
