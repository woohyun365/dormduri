import { describe, expect, it, vi } from 'vitest';

vi.mock('@repo/database/sql', () => ({
  getCurrentTimestamp: vi.fn(() => ({})),
}));

import type { PrismaService } from '../../platform/database/prisma.service.js';
import type {
  SupportTicketRecord,
  SupportTicketRepository,
} from '../repositories/support-ticket.repository.js';
import { SetSupportTicketEmailRepliesCommand } from './set-support-ticket-email-replies.command.js';

const now = new Date('2026-12-21T00:00:00.000Z');
const authUser = { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' } as const;
const ticket = {
  id: 'ticket-1',
  requesterUserId: 'user-1',
  category: 'BUG',
  subject: '버그 문의',
  status: 'CLOSED',
  relatedEntityId: null,
  appealCategory: null,
  emailReplyConsent: false,
  lastMessageAt: now,
  closedAt: now,
  createdAt: now,
  updatedAt: now,
} satisfies SupportTicketRecord;

function setup(found: SupportTicketRecord | null) {
  const setOwnedEmailReplies = vi.fn().mockResolvedValue(found);
  const command = new SetSupportTicketEmailRepliesCommand(
    { getDatabaseNow: vi.fn().mockResolvedValue(now) } as unknown as PrismaService,
    { setOwnedEmailReplies } as unknown as SupportTicketRepository,
  );
  return { command, setOwnedEmailReplies };
}

describe('SetSupportTicketEmailRepliesCommand', () => {
  it.each([true, false])(
    '본인 문의의 메일 답변을 받은 값(%s)으로 바꾸고 그 문의를 돌려준다',
    async (emailReplyConsent) => {
      const { command, setOwnedEmailReplies } = setup({ ...ticket, emailReplyConsent });

      await expect(
        command.execute({ authUser, ticketId: 'ticket-1', request: { emailReplyConsent } }),
      ).resolves.toMatchObject({
        ticket: { id: 'ticket-1', status: 'CLOSED', emailReplyConsent },
      });
      expect(setOwnedEmailReplies).toHaveBeenCalledExactlyOnceWith({
        ticketId: 'ticket-1',
        requesterUserId: 'user-1',
        emailReplyConsent,
        now,
      });
    },
  );

  it('본인 문의가 아니면 없는 문의로 답한다', async () => {
    const { command } = setup(null);

    await expect(
      command.execute({ authUser, ticketId: 'ticket-2', request: { emailReplyConsent: true } }),
    ).rejects.toHaveProperty('response.code', 'SUPPORT_TICKET_NOT_FOUND');
  });
});
