'use client';

import type {
  ActiveLegalDocumentsBundleResponse,
  LegalDocumentResponse,
} from '@repo/legal-contract';
import { ChevronRight, FileText } from 'lucide-react';
import { useId, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { ButtonBar, LoadAnnouncement, Skeleton, Spot, WordsBar } from '@/screens/ui/feedback';
import { Callout, FormMessage } from '@/screens/ui/form';
import { legalDocumentPaths } from '@/screens/ui/model/legalAddress';
import { flowMoveCopy, legalLinkCopy } from '../../model/frameCopy';
import type { QuestionSide } from '../../model/question';
import {
  ALL_CONSENT_CHECKS,
  NO_CONSENT_CHECKS,
  firstUncheckedConsent,
  type SignupConsentChecks,
  type SignupConsentItem,
} from '../../model/signupConsent';
import { signupConsentCopy, signupFlowCopy } from '../../model/signupCopy';
import { Checkbox } from '@/screens/ui/form';
import { LegalDocumentWindow } from '../LegalDocumentWindow';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import { AuthQuestion, questionAction, questionStack } from '../AuthQuestion';
import { SignupStepBar } from './SignupFrame';

export type SignupLegalDocuments =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'ready'; readonly bundle: ActiveLegalDocumentsBundleResponse };

export type SignupConsentStepProps = {
  documents: SignupLegalDocuments;
  checks: SignupConsentChecks;
  /** A document changed since the consent: the member agrees again. */
  stale: boolean;
  onChecksChange: (checks: SignupConsentChecks) => void;
  onRetry: () => void;
  onNext: () => void;
  onBack: () => void;
  from?: QuestionSide;
};

// Step 2: what signup needs agreed to. Without the documents in effect there is no version to agree to, so the step
// stops there with a way to read them again. The next button looks off with its reason under it until every item is
// checked (Owner 2026-12-09); pressed then, it moves the focus to the first item left.
export function SignupConsentStep({
  documents,
  checks,
  stale,
  onChecksChange,
  onRetry,
  onNext,
  onBack,
  from = null,
}: SignupConsentStepProps) {
  const copy = signupConsentCopy;
  const titleRef = useArrivalTitle(from !== null);
  const reasonId = useId();
  const ageRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);
  const collectionRef = useRef<HTMLInputElement>(null);
  const itemRefs: Record<SignupConsentItem, RefObject<HTMLInputElement | null>> = {
    age: ageRef,
    terms: termsRef,
    collection: collectionRef,
  };
  const left = firstUncheckedConsent(checks);
  const bundle = documents.status === 'ready' ? documents.bundle : null;
  const [reading, setReading] = useState<LegalDocumentResponse | null>(null);

  return (
    <AuthQuestion
      titleRef={titleRef}
      title={copy.title}
      from={from}
      step={<SignupStepBar step="LEGAL_CONSENT" />}
      back={{ label: flowMoveCopy.previous, onClick: onBack }}
      room="consent"
    >
      <LoadAnnouncement
        status={documents.status}
        words={{ loading: copy.loading.title, slow: copy.slow, done: copy.loaded }}
      />
      {stale && documents.status !== 'unavailable' ? (
        <Callout tone="caution" role="alert" title={copy.stale.title} detail={copy.stale.detail} />
      ) : null}
      {bundle ? (
        <form
          method="post"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (left) itemRefs[left].current?.focus();
            else onNext();
          }}
          className={questionStack}
        >
          <div className="flex flex-col">
            <div className="border-b border-stroke-subtle pb-1 lg:airy:pb-0">
              <Checkbox
                look="round"
                dense
                strong
                label={copy.all}
                checked={left === null}
                onChange={(checked) =>
                  onChecksChange(checked ? ALL_CONSENT_CHECKS : NO_CONSENT_CHECKS)
                }
              />
            </div>
            <ConsentItems
              bundle={bundle}
              checks={checks}
              itemRefs={itemRefs}
              onChange={(item, checked) => onChecksChange({ ...checks, [item]: checked })}
              onRead={setReading}
            />
            <PrivacyPolicyRow onRead={() => setReading(bundle.privacyPolicy)} />
          </div>
          <div {...questionAction}>
            <button
              type="submit"
              aria-disabled={left ? 'true' : undefined}
              aria-describedby={left ? reasonId : undefined}
              className={tallPrimaryButton}
            >
              {signupFlowCopy.next}
            </button>
            {left ? (
              <p id={reasonId} className="sr-only">
                {copy.incomplete}
              </p>
            ) : null}
          </div>
        </form>
      ) : (
        <div className={questionStack}>
          {documents.status === 'loading' ? null : (
            <>
              <FormMessage detail={copy.loadFailed.detail}>{copy.loadFailed.title}</FormMessage>
              <button
                type="button"
                onClick={() => {
                  // The button goes away while the documents load; the title keeps the keyboard's place.
                  titleRef.current?.focus();
                  onRetry();
                }}
                className={tallPrimaryButton}
              >
                {copy.loadFailed.retry}
              </button>
            </>
          )}
          <div className="flex flex-col">
            {documents.status === 'loading' ? <ItemsSkeleton /> : null}
            {/* It waits for no read: until the documents are here it opens the public page. */}
            <PrivacyPolicyRow />
          </div>
          {documents.status === 'loading' ? (
            <div {...questionAction}>
              <Skeleton>
                <ButtonBar of={signupFlowCopy.next} />
              </Skeleton>
            </div>
          ) : null}
        </div>
      )}
      {reading ? <LegalDocumentWindow document={reading} onClose={() => setReading(null)} /> : null}
    </AuthQuestion>
  );
}

// The rows while the documents are read, as tall as they come, so what stands under them stays where it is.
function ItemsSkeleton() {
  const copy = signupConsentCopy;
  const line = (label: string, room = 'lg:airy:min-h-14') => (
    <div className={`flex min-h-target-primary items-center gap-3.5 py-1 ${room}`}>
      <Spot className="size-6.5" />
      <WordsBar of={label} />
    </div>
  );
  return (
    <Skeleton className="text-body">
      <div className="border-b border-stroke-subtle pb-1 text-title-3 font-bold lg:airy:pb-0">
        {line(copy.all, 'lg:airy:min-h-17.5')}
      </div>
      <div className="flex flex-col pt-1 lg:airy:pt-2">
        {line(`${copy.required} ${copy.age}`)}
        {line(`${copy.required} ${copy.terms}`)}
        {line(`${copy.required} ${copy.collection}`)}
        <p className={`${summaryText}`}>
          <WordsBar of={copy.collectionSummary} />
        </p>
      </div>
    </Skeleton>
  );
}

/** The sentence under the collection item, in line with the item's name. */
const summaryText = 'pl-10 text-body-sm';

// The three items. The collection item tells the facts the law asks to tell at consent in one sentence; a document an
// item agrees to opens whole in a window beside its name (Owner 2026-12-28).
function ConsentItems({
  bundle,
  checks,
  itemRefs,
  onChange,
  onRead,
}: {
  bundle: ActiveLegalDocumentsBundleResponse;
  checks: SignupConsentChecks;
  itemRefs: Record<SignupConsentItem, Ref<HTMLInputElement>>;
  onChange: (item: SignupConsentItem, checked: boolean) => void;
  onRead: (document: LegalDocumentResponse) => void;
}) {
  const copy = signupConsentCopy;
  const id = useId();
  return (
    <ul className="flex flex-col pt-1 lg:airy:pt-2">
      <li>
        <Checkbox
          look="round"
          dense
          label={`${copy.required} ${copy.age}`}
          checked={checks.age}
          onChange={(checked) => onChange('age', checked)}
          inputRef={itemRefs.age}
        />
      </li>
      <li>
        <ItemHead
          name={copy.terms}
          onView={() => onRead(bundle.termsOfService)}
          checkbox={
            <Checkbox
              look="round"
              dense
              label={`${copy.required} ${copy.terms}`}
              checked={checks.terms}
              onChange={(checked) => onChange('terms', checked)}
              inputRef={itemRefs.terms}
            />
          }
        />
      </li>
      <li>
        <ItemHead
          name={copy.collection}
          onView={() => onRead(bundle.personalDataCollectionUseConsent)}
          checkbox={
            <Checkbox
              look="round"
              dense
              label={`${copy.required} ${copy.collection}`}
              checked={checks.collection}
              onChange={(checked) => onChange('collection', checked)}
              describedBy={`${id}-collection`}
              inputRef={itemRefs.collection}
            />
          }
        />
        <p id={`${id}-collection`} className={`${summaryText} text-fg-quiet`}>
          {copy.collectionSummary}
        </p>
      </li>
    </ul>
  );
}

/** '보기' at a row's end, which opens the document of the row. */
const viewWords = 'flex shrink-0 items-center gap-0.5 text-body-sm font-medium text-fg-muted';

function ItemHead({
  name,
  checkbox,
  onView,
}: {
  name: string;
  checkbox: ReactNode;
  onView: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 large-text:flex-wrap">
      {checkbox}
      <button
        type="button"
        onClick={onView}
        className={`${viewWords} ml-auto min-h-target-primary pl-2 focus-visible:focus-ring`}
      >
        {signupConsentCopy.view}
        <ChevronRight aria-hidden="true" className="size-4.5 text-fg-subtle-large" />
        <span className="sr-only"> ({name})</span>
      </button>
    </div>
  );
}

const policyRow =
  'mt-2 flex min-h-target-primary w-full items-center gap-3.5 border-t border-stroke-subtle pt-1 text-left airy:mt-2.5 lg:airy:min-h-14 lg:airy:pt-0 lg:airy:mt-3.5 large-text:flex-wrap focus-visible:focus-ring';

// The privacy policy under a line below the items: a row in their look with a document mark, named from 개인정보 처리방침 (LB-R1) and
// with no checkbox, since the policy is told, not agreed to (Personal Information Protection Act 30). It opens in the
// same window as the documents above it; without the documents it is a link to the public page, in a new tab so that
// what was typed stays.
function PrivacyPolicyRow({ onRead }: { onRead?: () => void }) {
  const copy = signupConsentCopy;
  const face = (after: ReactNode) => (
    <>
      <span className="flex size-6.5 shrink-0 items-center justify-center">
        <FileText aria-hidden="true" className="size-5 text-fg-muted" />
      </span>
      <span className="min-w-min flex-1 text-body">{copy.privacyTitle}</span>
      <span className={`${viewWords} ml-auto`}>
        {copy.view}
        {after}
        <ChevronRight aria-hidden="true" className="size-4.5 text-fg-subtle-large" />
      </span>
    </>
  );
  if (onRead) {
    return (
      <button type="button" onClick={onRead} className={policyRow}>
        {face(null)}
      </button>
    );
  }
  return (
    <a
      href={legalDocumentPaths.PRIVACY_POLICY}
      target="_blank"
      rel="noopener"
      className={policyRow}
    >
      {face(<span className="sr-only"> ({legalLinkCopy.newTab})</span>)}
    </a>
  );
}
