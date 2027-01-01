import {
  appendSupportTicketMessageResponseSchema,
  createSupportTicketResponseSchema,
  hideSupportTicketsResponseSchema,
  supportFaqListResponseSchema,
  supportTicketDetailResponseSchema,
  supportTicketListResponseSchema,
  type AppendSupportTicketMessageRequest,
  type AppendSupportTicketMessageResponse,
  type CreateSupportTicketResponse,
  type HideSupportTicketsResponse,
  type SupportFaqListResponse,
  type SupportTicketDetailResponse,
  type SupportTicketGroup,
  type SupportTicketListResponse,
} from '@repo/shared/support';
import { signedInRequest, type AccountResult } from '@/auth/api';
import type { InquiryGroup, NewInquiry } from '@/screens/support';
import { groupInquiries, type Inquiries } from '../inquiryList';

const TICKETS = '/api/support/tickets';
const ticketPath = (id: string) => `${TICKETS}/${encodeURIComponent(id)}`;

const groups: Record<InquiryGroup, SupportTicketGroup> = { active: 'ACTIVE', closed: 'CLOSED' };

/** Twenty of one group, newest first. */
const readGroup = (
  group: InquiryGroup,
  page: { readonly cursor?: string },
  signal?: AbortSignal,
): Promise<AccountResult<SupportTicketListResponse>> =>
  signedInRequest(
    `${TICKETS}?${new URLSearchParams({ group: groups[group], ...page }).toString()}`,
    supportTicketListResponseSchema,
    { signal },
  );

// The help center's calls through the BFF. The FAQ answers without a login; the inquiries are the member's own.
export const supportApi = {
  faqs: (signal?: AbortSignal): Promise<AccountResult<SupportFaqListResponse>> =>
    signedInRequest('/api/support/faq', supportFaqListResponseSchema, {
      signal,
      besideCheck: true,
    }),

  /** The first page of each group; a refusal of either is the answer. */
  inquiries: async (signal?: AbortSignal): Promise<AccountResult<Inquiries>> => {
    const [active, closed] = await Promise.all([
      readGroup('active', {}, signal),
      readGroup('closed', {}, signal),
    ]);
    if (!active.ok) return active;
    if (!closed.ok) return closed;
    return { ok: true, data: groupInquiries(active.data, closed.data) };
  },

  moreInquiries: (
    group: InquiryGroup,
    cursor: string,
  ): Promise<AccountResult<SupportTicketListResponse>> => readGroup(group, { cursor }),

  inquiry: (
    id: string,
    signal?: AbortSignal,
  ): Promise<AccountResult<SupportTicketDetailResponse>> =>
    signedInRequest(ticketPath(id), supportTicketDetailResponseSchema, { signal }),

  create: (inquiry: NewInquiry): Promise<AccountResult<CreateSupportTicketResponse>> =>
    signedInRequest(TICKETS, createSupportTicketResponseSchema, { method: 'POST', body: inquiry }),

  reply: (
    id: string,
    message: AppendSupportTicketMessageRequest,
  ): Promise<AccountResult<AppendSupportTicketMessageResponse>> =>
    signedInRequest(`${ticketPath(id)}/messages`, appendSupportTicketMessageResponseSchema, {
      method: 'POST',
      body: message,
    }),

  /** Takes closed inquiries out of the member's list; they stay as they are. */
  hide: (ticketIds: readonly string[]): Promise<AccountResult<HideSupportTicketsResponse>> =>
    signedInRequest(`${TICKETS}/hide`, hideSupportTicketsResponseSchema, {
      method: 'POST',
      body: { ticketIds },
    }),
};
