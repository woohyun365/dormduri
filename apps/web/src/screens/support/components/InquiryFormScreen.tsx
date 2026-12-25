'use client';

import { ShieldAlert } from 'lucide-react';
import { useRef, useState, type RefObject } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { primaryButton } from '@/screens/ui/controls/buttons';
import {
  Callout,
  Checkbox,
  FormField,
  FormMessage,
  Select,
  TextAreaField,
  type AuthPalette,
} from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, type RestrictedBar } from '@/screens/ui/nav';
import { appealAbout, type InquiryAddress } from '../model/inquiryAddress';
import {
  appealChoices,
  asRestricted,
  inquiryKinds,
  inquiryLimits,
  missingInquiryFields,
  startInquiry,
  type InquiryFailure,
  type InquiryField,
  type InquiryValues,
} from '../model/inquiryForm';
import { appealCategoryLabels, inquiryFormCopy, supportCategoryLabels } from '../model/supportCopy';

/** Sending the inquiry: not sent, running, over the limit until a time, or failed. */
export type InquirySubmit =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'limited'; readonly until: string }
  | { readonly status: Exclude<InquiryFailure['kind'], 'limited'> };

/** A form whose kinds are picked, so it can be sent. */
export type FilledInquiry = InquiryValues & {
  readonly category: NonNullable<InquiryValues['category']>;
};

// Writing an inquiry (/support/inquiries/new), for a member only. The kind first (the FAQ's kinds),
// an appeal not among them, then the subject and the body with their limits, and whether an answer is also mailed. An appeal about a record is
// the same form opened with that record in the address (OUX-Q3, OUX-Q24): what it is about stands on top, the kind is
// fixed and the appeal's own kind is the one the address names, or is asked when it names none. Both kinds are picked from a list that
// opens from the field (OUX-Q18). Sending is never held: a missing field says why under itself and takes the focus. A
// failed send keeps what was written and its reason takes the focus.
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
  const categoryRef = useRef<HTMLButtonElement>(null);
  const appealRef = useRef<HTMLButtonElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useFocusRequest(focus, { result: resultRef });
  const about = appealAbout(address);
  const pending = submit.status === 'pending';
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
      back={{ href: servicePaths.support, label: copy.back }}
      palette={palette}
      title={about ? copy.appealTitle : copy.title}
      description={
        about === 'measure'
          ? `${copy.appealDescription.measure} ${copy.appealOnce}`
          : about
            ? copy.appealDescription[about]
            : restricted
              ? copy.restrictedDescription
              : copy.description
      }
    >
      <form
        noValidate
        aria-busy={pending ? 'true' : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
        className="flex flex-col gap-6"
      >
        <SubmitMessage submit={submit} resultRef={resultRef} />
        {about ? (
          <section aria-label={copy.related[about].label} className="flex flex-col gap-2">
            <p className="text-body-sm font-medium">{copy.related[about].label}</p>
            <div className="flex items-start gap-3 rounded-panel border border-stroke-subtle bg-layer-default p-4">
              <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-fg-muted" />
              <p className="text-body-sm">{copy.related[about].detail}</p>
            </div>
          </section>
        ) : (
          <Select
            label={copy.category}
            placeholder={copy.categoryPlaceholder}
            sheetTitle={copy.pickerTitle(copy.category)}
            closeLabel={copy.pickerClose}
            options={inquiryKinds(restricted !== undefined).map((value) => ({
              value,
              label: supportCategoryLabels[value],
            }))}
            value={values.category}
            onChange={(value) => change({ category: value })}
            error={
              errors.has('category') && values.category === null ? copy.categoryMissing : undefined
            }
            fieldRef={categoryRef}
          />
        )}
        {values.category === 'APPEAL' ? (
          <Select
            label={copy.appealCategory}
            placeholder={copy.appealCategoryPlaceholder}
            sheetTitle={copy.pickerTitle(copy.appealCategory)}
            closeLabel={copy.pickerClose}
            options={appealChoices(address).map((value) => ({
              value,
              label: appealCategoryLabels[value],
            }))}
            value={values.appealCategory}
            onChange={(value) => change({ appealCategory: value })}
            error={errors.has('appealCategory') ? copy.appealCategoryMissing : undefined}
            fieldRef={appealRef}
          />
        ) : null}
        <FormField
          label={copy.subject}
          value={values.subject}
          onChange={(value) => change({ subject: value })}
          maxLength={inquiryLimits.subject}
          hint={copy.subjectHint}
          error={errors.has('subject') ? copy.subjectMissing : undefined}
          inputRef={subjectRef}
        />
        <TextAreaField
          label={copy.body}
          value={values.body}
          onChange={(value) => change({ body: value })}
          maxLength={inquiryLimits.body}
          placeholder={copy.bodyPlaceholder}
          hint={copy.bodyHint(values.body.length)}
          error={errors.has('body') ? copy.bodyMissing : undefined}
          areaRef={bodyRef}
        />
        <Checkbox
          label={copy.emailConsent}
          hint={restricted ? copy.restrictedEmailConsentHint : copy.emailConsentHint}
          checked={values.emailReplyConsent}
          onChange={(checked) => change({ emailReplyConsent: checked })}
        />
        <div className="w-full sm:w-auto sm:self-end">
          <button
            type="submit"
            aria-disabled={pending ? 'true' : undefined}
            className={`${primaryButton} px-8`}
          >
            {pending ? copy.submitting : about ? copy.appealSubmit : copy.submit}
          </button>
        </div>
      </form>
    </ActivityPage>
  );
}

// Why the inquiry was not sent: a limit as a caution with the time it ends, anything else in the danger look.
function SubmitMessage({
  submit,
  resultRef,
}: {
  submit: InquirySubmit;
  resultRef: RefObject<HTMLDivElement | null>;
}) {
  if (submit.status === 'idle' || submit.status === 'pending') return null;
  if (submit.status === 'limited') {
    const { title, detail } = inquiryFormCopy.limited;
    return (
      <Callout
        tone="caution"
        role="alert"
        focusRef={resultRef}
        title={title}
        detail={detail(submit.until)}
      />
    );
  }
  const { title, detail } = inquiryFormCopy[submit.status];
  return (
    <FormMessage focusRef={resultRef} detail={detail}>
      {title}
    </FormMessage>
  );
}
