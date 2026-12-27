import {
  appendSupportTicketMessageResponseSchema,
  createSupportTicketResponseSchema,
  supportFaqListResponseSchema,
  supportTicketDetailResponseSchema,
  supportTicketListResponseSchema,
  updateSupportTicketEmailReplyConsentResponseSchema,
  type AppendSupportTicketMessageRequest,
  type AppendSupportTicketMessageResponse,
  type CreateSupportTicketRequest,
  type CreateSupportTicketResponse,
  type SupportFaqListResponse,
  type SupportTicketDetailResponse,
  type SupportTicketListResponse,
  type UpdateSupportTicketEmailReplyConsentResponse,
} from '@repo/shared/support';
import { signedInRequest, type AccountResult } from '@/auth/api';

const TICKETS = '/api/support/tickets';
const ticketPath = (id: string) => `${TICKETS}/${encodeURIComponent(id)}`;

const readTickets = (query: string, signal?: AbortSignal) =>
  signedInRequest(`${TICKETS}${query}`, supportTicketListResponseSchema, { signal });

// The help center's calls through the BFF. The FAQ answers without a login; the inquiries are the member's own.
export const supportApi = {
  faqs: (signal?: AbortSignal): Promise<AccountResult<SupportFaqListResponse>> =>
    signedInRequest('/api/support/faq', supportFaqListResponseSchema, {
      signal,
      besideCheck: true,
    }),

  /** The newest three, for the home. */
  latestInquiries: (signal?: AbortSignal): Promise<AccountResult<SupportTicketListResponse>> =>
    readTickets('?limit=3', signal),

  /** The first twenty, newest first. */
  inquiries: (signal?: AbortSignal): Promise<AccountResult<SupportTicketListResponse>> =>
    readTickets('', signal),

  moreInquiries: (cursor: string): Promise<AccountResult<SupportTicketListResponse>> =>
    readTickets(`?${new URLSearchParams({ cursor }).toString()}`),

  inquiry: (
    id: string,
    signal?: AbortSignal,
  ): Promise<AccountResult<SupportTicketDetailResponse>> =>
    signedInRequest(ticketPath(id), supportTicketDetailResponseSchema, { signal }),

  create: (
    inquiry: CreateSupportTicketRequest,
  ): Promise<AccountResult<CreateSupportTicketResponse>> =>
    signedInRequest(TICKETS, createSupportTicketResponseSchema, { method: 'POST', body: inquiry }),

  reply: (
    id: string,
    message: AppendSupportTicketMessageRequest,
  ): Promise<AccountResult<AppendSupportTicketMessageResponse>> =>
    signedInRequest(`${ticketPath(id)}/messages`, appendSupportTicketMessageResponseSchema, {
      method: 'POST',
      body: message,
    }),

  /** Turns the mailed copy of this inquiry's answers on or off. */
  changeMail: (
    id: string,
    emailReplyConsent: boolean,
  ): Promise<AccountResult<UpdateSupportTicketEmailReplyConsentResponse>> =>
    signedInRequest(
      `${ticketPath(id)}/email-reply-consent`,
      updateSupportTicketEmailReplyConsentResponseSchema,
      { method: 'PATCH', body: { emailReplyConsent } },
    ),
};
