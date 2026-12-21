import {
  supportAppealCategorySchema,
  supportTicketRateLimitErrorSchema,
  type CreateSupportTicketRequest,
  type SupportAppealCategory,
  type SupportTicketCategory,
} from '@repo/shared/support';
import { appealAbout, type InquiryAddress } from './inquiryAddress';
import type { AppealAbout } from './supportRows';

// The inquiry form's values and its checks before sending, the same limits as the create contract
// (packages/shared/src/support/contract.ts: subject 1~120, body 1~4,000 after trimming, an appeal kind for APPEAL).
export type InquiryValues = {
  readonly category: SupportTicketCategory | null;
  readonly appealCategory: SupportAppealCategory | null;
  readonly subject: string;
  readonly body: string;
  readonly emailReplyConsent: boolean;
};

export type InquiryField = 'category' | 'appealCategory' | 'subject' | 'body';

export const inquiryLimits = { subject: 120, body: 4_000 } as const;

/** The appeal kinds the form offers: a report's result is appealed only from that report, a measure never as one. */
export function appealChoices(about: AppealAbout | null): readonly SupportAppealCategory[] {
  return supportAppealCategorySchema.options.filter(
    (kind) => (kind === 'REPORT_RESULT') === (about === 'report'),
  );
}

/** The form an address opens. */
export function startInquiry(address: InquiryAddress): InquiryValues {
  const { appeal, category } = address;
  return {
    category,
    appealCategory:
      appeal !== null && appealChoices(appealAbout(address)).includes(appeal) ? appeal : null,
    subject: '',
    body: '',
    emailReplyConsent: false,
  };
}

/** The fields that block sending, in the form's order (the first one takes the focus). */
export function missingInquiryFields(values: InquiryValues): readonly InquiryField[] {
  const missing: InquiryField[] = [];
  if (values.category === null) missing.push('category');
  if (values.category === 'APPEAL' && values.appealCategory === null)
    missing.push('appealCategory');
  if (values.subject.trim().length === 0) missing.push('subject');
  if (values.body.trim().length === 0) missing.push('body');
  return missing;
}

/** The create request of a filled form: the appeal's parts go only with an appeal. */
export function toCreateRequest(
  values: InquiryValues & { readonly category: SupportTicketCategory },
  { related, faq }: InquiryAddress,
): CreateSupportTicketRequest {
  const { category, appealCategory, subject, body, emailReplyConsent } = values;
  return {
    category,
    subject: subject.trim(),
    body: body.trim(),
    emailReplyConsent,
    ...(category === 'APPEAL' ? { appealCategory, relatedEntityId: related } : {}),
    ...(faq === null ? {} : { sourceFaqArticleId: faq }),
  };
}

type Refusal = { readonly code?: string; readonly retryAt?: string };

/**
 * Why an inquiry was not sent: over the hourly or daily limit until a time, about a record the service does not find for
 * this member, or a try that can be made again (`failed`, and `network` when it did not reach the service).
 */
export type InquiryFailure =
  | { readonly kind: 'limited'; readonly retryAt: string }
  | { readonly kind: 'relatedMissing' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'network' };

export function mapInquiryRefusal(refusal: Refusal): InquiryFailure {
  const limited = supportTicketRateLimitErrorSchema.safeParse(refusal);
  if (limited.success) return { kind: 'limited', retryAt: limited.data.retryAt };
  switch (refusal.code) {
    case 'SUPPORT_RELATED_REPORT_NOT_FOUND':
    case 'SUPPORT_RELATED_ENFORCEMENT_NOTICE_NOT_FOUND':
      return { kind: 'relatedMissing' };
    default:
      return { kind: 'failed' };
  }
}
