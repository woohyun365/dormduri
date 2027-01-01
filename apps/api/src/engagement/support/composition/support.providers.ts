import type { Provider } from '@nestjs/common';
import { SupportService } from '../application/support.service.js';
import { SupportFaqCache } from '../cache/support-faq.cache.js';
import { AppendSupportTicketMessageCommand } from '../commands/append-support-ticket-message.command.js';
import { CloseIdleSupportTicketsCommand } from '../commands/close-idle-support-tickets.command.js';
import { CloseWithdrawalRequestsCommand } from '../commands/close-withdrawal-requests.command.js';
import { CreateSupportTicketCommand } from '../commands/create-support-ticket.command.js';
import { HideSupportTicketsCommand } from '../commands/hide-support-tickets.command.js';
import { SetSupportTicketEmailRepliesCommand } from '../commands/set-support-ticket-email-replies.command.js';
import { SupportNotificationAppealMailRegistration } from '../notifications/support-notification-appeal-mail.registration.js';
import { SupportNotificationSubjectRegistration } from '../notifications/support-notification-subject.registration.js';
import { SupportNotificationService } from '../notifications/support-notification.service.js';
import { SupportFaqQuery } from '../queries/support-faq.query.js';
import { SupportTicketDetailQuery } from '../queries/support-ticket-detail.query.js';
import { SupportTicketListQuery } from '../queries/support-ticket-list.query.js';
import { SupportFaqRepository } from '../repositories/support-faq.repository.js';
import { SupportTicketRepository } from '../repositories/support-ticket.repository.js';
import { WithdrawalRequestRegistration } from '../withdrawal-request/withdrawal-request.registration.js';

export const SUPPORT_PROVIDERS: Provider[] = [
  SupportService,
  CreateSupportTicketCommand,
  AppendSupportTicketMessageCommand,
  SetSupportTicketEmailRepliesCommand,
  HideSupportTicketsCommand,
  CloseIdleSupportTicketsCommand,
  CloseWithdrawalRequestsCommand,
  WithdrawalRequestRegistration,
  SupportTicketListQuery,
  SupportTicketDetailQuery,
  SupportFaqQuery,
  SupportFaqCache,
  SupportTicketRepository,
  SupportFaqRepository,
  SupportNotificationService,
  SupportNotificationSubjectRegistration,
  SupportNotificationAppealMailRegistration,
];
