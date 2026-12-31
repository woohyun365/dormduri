'use client';

import { useId, useRef, useState, type RefObject } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { tallPrimaryButton } from '@/screens/ui/controls/buttons';
import {
  Checkbox,
  ChoiceGroup,
  FormField,
  ResultNote,
  TextAreaField,
  type AuthPalette,
} from '@/screens/ui/form';
import { useFocusAfterResult, useFocusRequest } from '@/screens/ui/form/focus';
import { BottomAction } from '@/screens/ui/frame';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { ActivityPage, crumbs, type RestrictedBar } from '@/screens/ui/nav';
import { appealAbout, type InquiryAddress } from '../model/inquiryAddress';
import {
  appealChoices,
  asRestricted,
  inquiryKinds,
  bodyLimit,
  inquiryLimits,
  isBodyTooLong,
  isSubjectTooLong,
  missingInquiryFields,
  startInquiry,
  type InquiryFailure,
  type InquiryField,
  type InquiryValues,
} from '../model/inquiryForm';
import { appealCategoryLabels, inquiryFormCopy, supportCategoryLabels } from '../model/supportCopy';

/**
 * Sending the inquiry: not sent, running, over the limit until a time, or failed. `held` keeps the button off until that
 * time.
 */
export type InquirySubmit =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'limited'; readonly until: string; readonly held?: boolean }
  | { readonly status: Exclude<InquiryFailure['kind'], 'limited'> };

/** A form whose kinds are picked, so it can be sent. */
export type FilledInquiry = InquiryValues & {
  readonly category: NonNullable<InquiryValues['category']>;
};

// Writing an inquiry (/support/inquiries/new), for a member only. The kind first (the FAQ's kinds),
// an appeal not among them, then the subject and the body with their limits, and whether an answer is also mailed. An appeal about a record is
// the same form opened with that record in the address (OUX-Q3, OUX-Q24): the description says what it is about, the kind is
// fixed and the appeal's own kind is the one the address names, or is asked when it names none. Both kinds are words
// side by side, all in view (Owner 2026-12-28, instead of the list of OUX-Q18). A subject carried over from an older inquiry may be longer than the limit: it stays
// whole and says why it must be shorter. Only a limit holds the button, until the time the service names.
// Else it can be pressed: a missing field says why under itself and takes the focus, and a failed send keeps what was written and its reason takes the focus.
export function InquiryFormScreen({
  address,
  unreadCount,
  restricted,
  submit = { status: 'idle' },
  focus = null,
  onSubmit,
  initial,
  palette = 'auto',
}: {
  /** What the page's address says: the kind, the appeal's record and the question opened last. */
  address: InquiryAddress;
  unreadCount: number;
  /** The bar of a suspended or banned member, who writes an appeal or a privacy request only (SC-R7). */
  restricted?: RestrictedBar;
  submit?: InquirySubmit;
  focus?: FocusRequest<'result'> | null;
  onSubmit?: (values: FilledInquiry) => void;
  /** What the form starts with beside the address: an answer a closed inquiry refused, or a story's values. */
  initial?: Partial<InquiryValues>;
  palette?: AuthPalette;
}) {
  const [written, setWritten] = useState<InquiryValues>({ ...startInquiry(address), ...initial });
  // The session check may say that the member is restricted while they write, so only their kind follows it.
  const values = restricted ? asRestricted(written, address) : written;
  const [errors, setErrors] = useState<ReadonlySet<InquiryField>>(new Set());
  const categoryRef = useRef<HTMLInputElement>(null);
  const appealRef = useRef<HTMLInputElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const resultId = useId();
  useFocusRequest(focus, { result: resultRef });
  const about = appealAbout(address);
  const pending = submit.status === 'pending';
  const held = submit.status === 'limited' && submit.held === true;
  const said = submit.status !== 'idle' && !pending;
  useFocusAfterResult(said, pending, submitRef);
  const copy = inquiryFormCopy;

  function change(patch: Partial<InquiryValues>) {
    setWritten((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = new Set(current);
      for (const key of Object.keys(patch)) next.delete(key as InquiryField);
      return next;
    });
  }

  function send() {
    if (pending) return;
    if (held) return resultRef.current?.focus();
    const missing = missingInquiryFields(values);
    setErrors(new Set(missing));
    const first = missing[0];
    if (first === 'category') categoryRef.current?.focus();
    else if (first === 'appealCategory') appealRef.current?.focus();
    else if (first === 'subject') subjectRef.current?.focus();
    else if (first === 'body') bodyRef.current?.focus();
    else if (values.category !== null) onSubmit?.({ ...values, category: values.category });
  }

  return (
    <ActivityPage
      current="support"
      viewer={{ signedIn: true, unreadCount, restricted }}
      homeHref={AUTH_ARRIVAL_PATH}
      back={[crumbs.support]}
      palette={palette}
      title={about ? copy.appealTitle : copy.title}
      description={
        about === 'measure'
          ? `${copy.appealDescription.measure} ${copy.appealOnce}`
          : about
            ? copy.appealDescription[about]
            : undefined
      }
    >
      <form
        noValidate
        aria-busy={pending ? 'true' : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
        className="flex flex-col gap-7"
      >
        {about ? null : (
          <ChoiceGroup
            look="chips"
            label={copy.category}
            options={inquiryKinds(restricted !== undefined).map((value) => ({
              value,
              label: supportCategoryLabels[value],
            }))}
            value={values.category}
            onChange={(value) => change({ category: value })}
            error={
              errors.has('category') && values.category === null ? copy.categoryMissing : undefined
            }
            firstRef={categoryRef}
          />
        )}
        {values.category === 'APPEAL' ? (
          <ChoiceGroup
            look="chips"
            label={copy.appealCategory}
            options={appealChoices(address).map((value) => ({
              value,
              label: appealCategoryLabels[value],
            }))}
            value={values.appealCategory}
            onChange={(value) => change({ appealCategory: value })}
            error={errors.has('appealCategory') ? copy.appealCategoryMissing : undefined}
            firstRef={appealRef}
          />
        ) : null}
        <FormField
          label={copy.subject}
          value={values.subject}
          onChange={(value) => change({ subject: value })}
          maxLength={inquiryLimits.subject}
          look="tall"
          count={copy.subjectHint(values.subject.length)}
          error={
            isSubjectTooLong(values.subject)
              ? copy.subjectTooLong
              : errors.has('subject')
                ? copy.subjectMissing
                : undefined
          }
          inputRef={subjectRef}
        />
        <TextAreaField
          label={copy.body}
          value={values.body}
          onChange={(value) => change({ body: value })}
          maxLength={bodyLimit(values)}
          placeholder={copy.bodyPlaceholder}
          count={copy.bodyHint(values.body.length, bodyLimit(values))}
          error={
            isBodyTooLong(values)
              ? copy.bodyTooLong(bodyLimit(values))
              : errors.has('body')
                ? copy.bodyMissing
                : undefined
          }
          areaRef={bodyRef}
        />
        <Checkbox
          look="plain"
          label={copy.emailConsent}
          checked={values.emailReplyConsent}
          onChange={(checked) => change({ emailReplyConsent: checked })}
        />
        <BottomAction
          note={said ? <SubmitMessage id={resultId} submit={submit} resultRef={resultRef} /> : null}
        >
          <button
            ref={submitRef}
            type="submit"
            aria-disabled={pending || held ? 'true' : undefined}
            aria-describedby={said ? resultId : undefined}
            className={tallPrimaryButton}
          >
            {pending ? copy.submitting : about ? copy.appealSubmit : copy.submit}
          </button>
        </BottomAction>
      </form>
    </ActivityPage>
  );
}

// Why the inquiry was not sent: a limit as a caution with the time it ends, anything else in the danger look.
function SubmitMessage({
  id,
  submit,
  resultRef,
}: {
  id: string;
  submit: InquirySubmit;
  resultRef: RefObject<HTMLDivElement | null>;
}) {
  if (submit.status === 'idle' || submit.status === 'pending') return null;
  if (submit.status === 'limited') {
    const { title, detail } = inquiryFormCopy.limited;
    return (
      <ResultNote
        id={id}
        tone="caution"
        focusRef={resultRef}
        title={title}
        detail={detail(submit.until)}
      />
    );
  }
  const { title, detail } = inquiryFormCopy[submit.status];
  return <ResultNote id={id} tone="danger" focusRef={resultRef} title={title} detail={detail} />;
}
