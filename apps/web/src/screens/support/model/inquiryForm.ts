import {
  SUPPORT_APPEAL_ALREADY_SUBMITTED_CODE,
  SUPPORT_APPEAL_DECISION_FINAL_CODE,
  SUPPORT_MESSAGE_MAX_LENGTH,
  SUPPORT_SUBJECT_MAX_LENGTH,
  supportAppealCategorySchema,
  supportBodyMaxLength,
  supportTicketCategorySchema,
  supportTicketRateLimitErrorSchema,
  type CreateSupportTicketRequest,
  type SupportAppealCategory,
  type SupportTicketCategory,
} from '@repo/shared/support';
import type { InquiryAddress } from './inquiryAddress';

// The inquiry form's values and its checks before sending, the same limits as the create contract
// (packages/shared/src/support/contract.ts: subject 1~50, body 1~1,000 or an appeal's 1~2,000 after trimming, an appeal
// kind for APPEAL).
export type InquiryValues = {
  readonly category: SupportTicketCategory | null;
  readonly appealCategory: SupportAppealCategory | null;
  readonly subject: string;
  readonly body: string;
};

export type InquiryField = 'category' | 'appealCategory' | 'subject' | 'body';

/** `reply` is for what follows an inquiry, whatever its kind; a new inquiry's text has `bodyLimit`. */
export const inquiryLimits = {
  subject: SUPPORT_SUBJECT_MAX_LENGTH,
  reply: SUPPORT_MESSAGE_MAX_LENGTH,
} as const;

/** How long a new inquiry's text may be: an appeal has more room, as one against a measure takes no second message. */
export const bodyLimit = ({ category }: Pick<InquiryValues, 'category'>) =>
  supportBodyMaxLength(category);

/**
 * The appeal kinds the form offers. An address that names a record with its kind fixes that kind, as the record's page
 * finds the appeal by it; any other offers the kinds of a measure, since a report's result is appealed only from that
 * report.
 */
export function appealChoices({
  appeal,
  related,
}: Pick<InquiryAddress, 'appeal' | 'related'>): readonly SupportAppealCategory[] {
  if (appeal !== null && related !== null) return [appeal];
  return supportAppealCategorySchema.options.filter((kind) => kind !== 'REPORT_RESULT');
}

/**
 * The kinds a new inquiry offers. An appeal is not one of them, as it starts from its record's page; a suspended or
 * banned member writes only a privacy request beside it (docs/policies/support-communication.md SC-R7).
 */
export function inquiryKinds(restricted: boolean): readonly SupportTicketCategory[] {
  return restricted
    ? ['PRIVACY_REQUEST']
    : supportTicketCategorySchema.options.filter((kind) => kind !== 'APPEAL');
}

/** The form an address opens. */
export function startInquiry(address: InquiryAddress): InquiryValues {
  const { appeal, category } = address;
  return {
    category,
    appealCategory: appeal !== null && appealChoices(address).includes(appeal) ? appeal : null,
    subject: '',
    body: '',
  };
}

/** What a restricted member writes: an appeal of its record, or the one kind they can write without one. */
export function asRestricted(
  values: InquiryValues,
  { related }: Pick<InquiryAddress, 'related'>,
): InquiryValues {
  return related === null ? { ...values, category: 'PRIVACY_REQUEST' } : values;
}

/** A subject carried over from an inquiry of before the limit became 50: it stays whole and the member shortens it. */
export function isSubjectTooLong(subject: string): boolean {
  return subject.length > inquiryLimits.subject;
}

/** Words written while the form still had an appeal's room, before the session said the member writes another kind. */
export function isBodyTooLong(values: Pick<InquiryValues, 'category' | 'body'>): boolean {
  return values.body.length > bodyLimit(values);
}

/** The fields that block sending, in the form's order (the first one takes the focus). */
export function missingInquiryFields(values: InquiryValues): readonly InquiryField[] {
  const missing: InquiryField[] = [];
  if (values.category === null) missing.push('category');
  if (values.category === 'APPEAL' && values.appealCategory === null)
    missing.push('appealCategory');
  if (values.subject.trim().length === 0 || isSubjectTooLong(values.subject))
    missing.push('subject');
  if (values.body.trim().length === 0 || isBodyTooLong(values)) missing.push('body');
  return missing;
}

/** What the form sends. Answers come as notifications, so it asks for no mail (support-communication.md). */
export type NewInquiry = Omit<CreateSupportTicketRequest, 'emailReplyConsent'>;

/** The create request of a filled form: the appeal's parts go only with an appeal. */
export function toCreateRequest(
  values: InquiryValues & { readonly category: SupportTicketCategory },
  { related, faq }: InquiryAddress,
): NewInquiry {
  const { category, appealCategory, subject, body } = values;
  return {
    category,
    subject: subject.trim(),
    body: body.trim(),
    ...(category === 'APPEAL' ? { appealCategory, relatedEntityId: related } : {}),
    ...(faq === null ? {} : { sourceFaqArticleId: faq }),
  };
}

type Refusal = { readonly code?: string; readonly retryAt?: string };

/**
 * Why an inquiry was not sent: over the hourly or daily limit until a time, about a record the service does not find for
 * this member, against a measure already appealed (it takes one appeal), or a try that can be made again (`failed`, and `network` when it did not reach the service).
 */
export type InquiryFailure =
  | { readonly kind: 'limited'; readonly retryAt: string }
  | { readonly kind: 'relatedMissing' }
  | { readonly kind: 'alreadyAppealed' }
  | { readonly kind: 'appealFinal' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'network' };

export function mapInquiryRefusal(refusal: Refusal): InquiryFailure {
  const limited = supportTicketRateLimitErrorSchema.safeParse(refusal);
  if (limited.success) return { kind: 'limited', retryAt: limited.data.retryAt };
  switch (refusal.code) {
    case 'SUPPORT_RELATED_REPORT_NOT_FOUND':
    case 'SUPPORT_RELATED_ENFORCEMENT_NOTICE_NOT_FOUND':
      return { kind: 'relatedMissing' };
    case SUPPORT_APPEAL_ALREADY_SUBMITTED_CODE:
      return { kind: 'alreadyAppealed' };
    case SUPPORT_APPEAL_DECISION_FINAL_CODE:
      return { kind: 'appealFinal' };
    default:
      return { kind: 'failed' };
  }
}
