import type { SupportTicketCategory } from '@repo/shared/support';
import { inquiryDetailCopy as copy } from './supportCopy';

/** That an inquiry was sent, and what comes next; a restricted member's inquiry has nothing to say of the latter. */
export function inquirySent(
  category: SupportTicketCategory,
  restricted: boolean,
): { readonly done: string; readonly next: string | null } {
  const kind = category === 'APPEAL' ? 'appeal' : 'inquiry';
  return { done: copy.sent[kind], next: (restricted ? copy.restrictedNext : copy.next)[kind] };
}
