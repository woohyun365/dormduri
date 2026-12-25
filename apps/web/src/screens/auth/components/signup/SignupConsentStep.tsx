'use client';

import type {
  ActiveLegalDocumentsBundleResponse,
  LegalDocumentResponse,
} from '@repo/legal-contract';
import { ChevronDown, ChevronRight, FileText } from 'lucide-react';
import { useId, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';
import { primaryButton } from '@/screens/ui/controls';
import { Bar, LoadAnnouncement, Skeleton } from '@/screens/ui/feedback';
import { Callout, FormMessage } from '@/screens/ui/form';
import { FormColumn, formStack } from '@/screens/ui/frame';
import { legalDocumentPaths } from '@/screens/ui/model/legalAddress';
import { legalLinkCopy } from '../../model/frameCopy';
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
import { textLink } from '../textLink';
import { CollectionFacts } from './CollectionFacts';
import { PreviousStep, SignupStepBar } from './SignupFrame';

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
  arrived?: boolean;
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
  arrived = false,
}: SignupConsentStepProps) {
  const copy = signupConsentCopy;
  const titleRef = useArrivalTitle(arrived);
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

  return (
    <FormColumn
      titleRef={titleRef}
      title={copy.title}
      step={<SignupStepBar step="LEGAL_CONSENT" />}
      secondary={<PreviousStep onClick={onBack} />}
    >
      <LoadAnnouncement
        status={documents.status}
        words={{ loading: copy.loading.title, done: copy.loaded }}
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
          className={formStack}
        >
          <Checkbox
            strong
            label={copy.all}
            checked={left === null}
            onChange={(checked) => onChecksChange(checked ? ALL_CONSENT_CHECKS : NO_CONSENT_CHECKS)}
          />
          <ConsentItems
            bundle={bundle}
            checks={checks}
            itemRefs={itemRefs}
            onChange={(item, checked) => onChecksChange({ ...checks, [item]: checked })}
          />
          <PrivacyPolicyRow />
          <div className="flex flex-col gap-2">
            <button
              type="submit"
              aria-disabled={left ? 'true' : undefined}
              aria-describedby={left ? reasonId : undefined}
              className={primaryButton}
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
      ) : documents.status === 'loading' ? (
        <ItemsSkeleton />
      ) : (
        <div className={formStack}>
          <FormMessage detail={copy.loadFailed.detail}>{copy.loadFailed.title}</FormMessage>
          <button
            type="button"
            onClick={() => {
              // The button goes away while the documents load; the title keeps the keyboard's place.
              titleRef.current?.focus();
              onRetry();
            }}
            className={primaryButton}
          >
            {copy.loadFailed.retry}
          </button>
        </div>
      )}
    </FormColumn>
  );
}

const itemBox =
  'flex flex-col gap-2 rounded-control border border-stroke-subtle bg-layer-default px-3 py-2';

// The places of the whole form while the documents are read, as tall as the form, so the way back under it stays where
// it is: the summary's own words keep the room of its lines at every width.
function ItemsSkeleton() {
  const line = (width: string) => (
    <div className="flex min-h-target-min flex-col justify-center text-body-sm">
      <Bar className={width} />
    </div>
  );
  return (
    <Skeleton className={formStack}>
      <div className="flex min-h-target-min flex-col justify-center text-body">
        <Bar className="w-40" />
      </div>
      <div className="flex flex-col gap-2">
        <div className={itemBox}>{line('w-40')}</div>
        <div className={itemBox}>{line('w-44')}</div>
        <div className={itemBox}>
          {line('w-52')}
          <div className="grid pl-8 text-label">
            <span className="invisible col-start-1 row-start-1">
              {signupConsentCopy.collectionSummary}
            </span>
            <div className="col-start-1 row-start-1">
              <Bar className="w-full" />
              <Bar className="w-3/4" />
            </div>
          </div>
          <div className="flex min-h-target-min flex-col justify-center pl-8 text-label">
            <Bar className="w-24" />
          </div>
        </div>
      </div>
      <div className="flex min-h-target-primary flex-col justify-center rounded-control border border-stroke-subtle px-3 py-2 text-body-sm">
        <Bar className="w-32" />
      </div>
      <div className="flex min-h-target-primary flex-col items-center justify-center rounded-control border border-stroke-subtle text-body">
        <Bar className="w-14" />
      </div>
    </Skeleton>
  );
}

// The three items. The collection item tells the facts the law asks to tell at consent in one sentence, with the
// document's own sections folded under it (Owner 2026-12-09, 2026-12-12).
function ConsentItems({
  bundle,
  checks,
  itemRefs,
  onChange,
}: {
  bundle: ActiveLegalDocumentsBundleResponse;
  checks: SignupConsentChecks;
  itemRefs: Record<SignupConsentItem, Ref<HTMLInputElement>>;
  onChange: (item: SignupConsentItem, checked: boolean) => void;
}) {
  const copy = signupConsentCopy;
  const id = useId();
  const [reading, setReading] = useState<LegalDocumentResponse | null>(null);
  return (
    <>
      <ul className="flex flex-col gap-2">
        <li className={itemBox}>
          <Checkbox
            label={`${copy.required} ${copy.age}`}
            checked={checks.age}
            onChange={(checked) => onChange('age', checked)}
            inputRef={itemRefs.age}
          />
        </li>
        <li className={itemBox}>
          <ItemHead
            name={copy.terms}
            onView={() => setReading(bundle.termsOfService)}
            checkbox={
              <Checkbox
                label={`${copy.required} ${copy.terms}`}
                checked={checks.terms}
                onChange={(checked) => onChange('terms', checked)}
                inputRef={itemRefs.terms}
              />
            }
          />
        </li>
        <li className={itemBox}>
          <ItemHead
            name={copy.collection}
            onView={() => setReading(bundle.personalDataCollectionUseConsent)}
            checkbox={
              <Checkbox
                label={`${copy.required} ${copy.collection}`}
                checked={checks.collection}
                onChange={(checked) => onChange('collection', checked)}
                describedBy={`${id}-collection`}
                inputRef={itemRefs.collection}
              />
            }
          />
          <p id={`${id}-collection`} className="pl-8 text-label text-fg-muted">
            {copy.collectionSummary}
          </p>
          <details className="group/facts pl-8">
            <summary className="flex min-h-target-min cursor-pointer list-none items-center gap-1 text-label font-medium text-fg-muted focus-visible:focus-ring">
              {copy.collectionToggle}
              <ChevronDown
                aria-hidden="true"
                className="size-3.5 shrink-0 group-open/facts:rotate-180"
              />
            </summary>
            <CollectionFacts sections={bundle.personalDataCollectionUseConsent.sections} />
          </details>
        </li>
      </ul>
      {reading ? <LegalDocumentWindow document={reading} onClose={() => setReading(null)} /> : null}
    </>
  );
}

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
    <div className="flex items-center justify-between gap-3">
      {checkbox}
      <button type="button" onClick={onView} className={`${textLink} shrink-0 text-body-sm`}>
        {signupConsentCopy.view}
        <span className="sr-only"> ({name})</span>
      </button>
    </div>
  );
}

// The privacy policy under the items: a row in their look with a document mark, one link named from 개인정보 처리방침
// (LB-R1) and no checkbox, since the policy is told, not agreed to (Personal Information Protection Act 30).
function PrivacyPolicyRow() {
  const copy = signupConsentCopy;
  return (
    <a
      href={legalDocumentPaths.PRIVACY_POLICY}
      target="_blank"
      rel="noopener"
      className="flex min-h-target-primary items-center gap-3 rounded-control border border-stroke-subtle bg-layer-default px-3 py-2 focus-visible:focus-ring"
    >
      <FileText aria-hidden="true" className="size-5 shrink-0 text-fg-brand" />
      <span className="min-w-0 flex-1 text-body-sm font-medium">{copy.privacyTitle}</span>
      <span className="flex shrink-0 items-center gap-0.5 text-body-sm font-medium text-fg-brand">
        {copy.privacyOpen}
        <span className="sr-only"> ({legalLinkCopy.newTab})</span>
        <ChevronRight aria-hidden="true" className="size-4" />
      </span>
    </a>
  );
}
