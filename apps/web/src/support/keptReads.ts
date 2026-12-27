import type {
  SupportFaqListResponse,
  SupportTicketDetailResponse,
  SupportTicketListResponse,
} from '@repo/shared/support';
import type { Keep } from '@/auth/pageMemory';

// What the tab keeps of the help center's reads (auth/pageMemory.ts). The questions are everyone's.
export const faqsKeep: Keep<SupportFaqListResponse> = { name: 'faqs', everyone: true };
export const inquiriesKeep: Keep<SupportTicketListResponse> = { name: 'inquiries' };
export const latestInquiriesKeep: Keep<SupportTicketListResponse> = { name: 'inquiries:latest' };
/** The decision on an appeal does not show before the check (AU-R76), so an appeal is not kept at all. */
export const inquiryKeep = (id: string): Keep<SupportTicketDetailResponse> => ({
  name: `inquiry:${id}`,
  unless: ({ ticket }) => ticket.appealCategory !== null,
});
