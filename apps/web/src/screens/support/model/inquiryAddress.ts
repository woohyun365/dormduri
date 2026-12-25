import {
  supportAppealCategorySchema,
  supportTicketCategorySchema,
  type SupportAppealCategory,
  type SupportTicketCategory,
} from '@repo/shared/support';
import { servicePaths } from '../../ui/model/servicePaths';
import type { AppealAbout } from './supportRows';

/** What the address of the writing page says (/support/inquiries/new?category=&appeal=&related=&faq=). */
export type InquiryAddress = {
  readonly category: SupportTicketCategory | null;
  readonly appeal: SupportAppealCategory | null;
  /** The record an appeal is about. */
  readonly related: string | null;
  /** The question the member opened last before writing. */
  readonly faq: string | null;
};

export type AddressQuery = Readonly<Record<string, string | readonly string[] | undefined>>;

// The characters a return path accepts (screens/auth/model/loginRedirect.ts), so the address kept here comes back whole
// after a login.
const plainValue = /^[A-Za-z0-9._~-]{1,128}$/;

const single = (value: string | readonly string[] | undefined): string | null =>
  typeof value === 'string' && plainValue.test(value) ? value : null;

/** The kind in an address, or null for none and for one the service does not have. */
export function readCategory(query: AddressQuery): SupportTicketCategory | null {
  return supportTicketCategorySchema.safeParse(single(query.category)).data ?? null;
}

export function readInquiryAddress(query: AddressQuery): InquiryAddress {
  const category = readCategory(query);
  const isAppeal = category === 'APPEAL';
  return {
    category,
    appeal: isAppeal
      ? (supportAppealCategorySchema.safeParse(single(query.appeal)).data ?? null)
      : null,
    related: isAppeal ? single(query.related) : null,
    faq: single(query.faq),
  };
}

/**
 * An appeal's address that names no record. An appeal starts only from the measure or the report it is about
 * (docs/policies/incident-enforcement.md IE-R9), so the member is sent to their records instead of the form.
 */
export const isAppealWithoutRecord = ({ category, related }: InquiryAddress): boolean =>
  category === 'APPEAL' && related === null;

/** What an address with a record is an appeal about; null when it names no record. */
export function appealAbout({ appeal, related }: InquiryAddress): AppealAbout | null {
  if (related === null) return null;
  return appeal === 'REPORT_RESULT' ? 'report' : 'measure';
}

/** The writing page's address with only what is given, for the links to it and the way back to it after a login. */
export function inquiryFormPath({
  category = null,
  appeal = null,
  related = null,
  faq = null,
}: Partial<InquiryAddress> = {}): string {
  // encodeURIComponent and not URLSearchParams, which writes the ~ a value may have as %7E: the login refuses a percent.
  const query = Object.entries({ category, appeal, related, faq })
    .flatMap(([name, value]) => (value === null ? [] : [`${name}=${encodeURIComponent(value)}`]))
    .join('&');
  return query ? `${servicePaths.newInquiry}?${query}` : servicePaths.newInquiry;
}
