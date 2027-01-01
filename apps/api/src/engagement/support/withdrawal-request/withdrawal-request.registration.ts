import { Injectable } from '@nestjs/common';
import { SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID } from '@repo/shared/support';
import { readOpenSupportTickets } from '@repo/support-data-access';
import { PrismaService } from '#platform/database/prisma.service.js';
import { WithdrawalRequestRegistry } from '#user/account-lifecycle/ports/withdrawal-request.port.js';
import { CloseWithdrawalRequestsCommand } from '../commands/close-withdrawal-requests.command.js';
import { CreateSupportTicketCommand } from '../commands/create-support-ticket.command.js';

const WITHDRAWAL_REQUEST = {
  category: 'PRIVACY_REQUEST',
  relatedEntityId: SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
} as const;

/** The withdrawal request of a restricted member is an inquiry the service words (support-communication.md SC-R4). */
@Injectable()
export class WithdrawalRequestRegistration {
  constructor(
    requests: WithdrawalRequestRegistry,
    prisma: PrismaService,
    createTicket: CreateSupportTicketCommand,
    closeRequests: CloseWithdrawalRequestsCommand,
  ) {
    requests.register({
      send: async (member) => {
        const { ticket } = await createTicket.execute({
          authUser: member,
          request: {
            ...WITHDRAWAL_REQUEST,
            subject: '탈퇴 요청',
            body: '계정 탈퇴를 요청합니다. 탈퇴 전 안내를 모두 확인했습니다.',
            emailReplyConsent: false,
          },
        });
        return ticket.id;
      },
      readOpen: (requesterUserId) =>
        readOpenSupportTickets(prisma, { requesterUserId, ...WITHDRAWAL_REQUEST }),
      close: (requesterUserId, requests) => closeRequests.execute({ requesterUserId, requests }),
    });
  }
}
