import type { Prisma } from '@repo/database/client';
import { describe, expect, it, vi } from 'vitest';
import { NotificationMailChoices } from './notification-mail-choices.js';

const client = {} as Prisma.TransactionClient;
const ticketRecord = {
  recipientUserId: 'member-1',
  targetType: 'SUPPORT_TICKET',
  targetId: 'ticket-1',
} as const;

describe('NotificationMailChoices', () => {
  it('등록한 읽기 함수에 받는 회원과 문의 id를 넘기고 그 답을 돌려준다', async () => {
    const choices = new NotificationMailChoices();
    const reader = vi.fn().mockResolvedValue(true);
    choices.registerSupportTicketMailChoice(reader);

    await expect(choices.wantsMail(client, ticketRecord)).resolves.toBe(true);
    expect(reader).toHaveBeenCalledWith(client, {
      recipientUserId: 'member-1',
      ticketId: 'ticket-1',
    });
  });

  it('문의가 아닌 알림은 읽지 않고 보내지 않는다고 답한다', async () => {
    const choices = new NotificationMailChoices();
    const reader = vi.fn().mockResolvedValue(true);
    choices.registerSupportTicketMailChoice(reader);

    await expect(
      choices.wantsMail(client, { ...ticketRecord, targetType: 'CHAT_THREAD' }),
    ).resolves.toBe(false);
    expect(reader).not.toHaveBeenCalled();
  });

  it('이용 제한 고지는 회신 동의를 읽지 않고 보낸다고 답한다', async () => {
    const choices = new NotificationMailChoices();
    const reader = vi.fn().mockResolvedValue(false);
    choices.registerSupportTicketMailChoice(reader);

    await expect(
      choices.wantsMail(client, { ...ticketRecord, targetType: 'ENFORCEMENT' }),
    ).resolves.toBe(true);
    expect(reader).not.toHaveBeenCalled();
  });

  it('이의 결과는 따로 등록한 읽기 함수의 답을 따른다', async () => {
    const choices = new NotificationMailChoices();
    const choice = vi.fn().mockResolvedValue(false);
    const decision = vi.fn().mockResolvedValue(true);
    choices.registerSupportTicketMailChoice(choice);
    expect(() => choices.takesAppealDecisionMail(client, ticketRecord)).toThrow('is registered');
    choices.registerAppealDecisionMail(decision);

    await expect(choices.takesAppealDecisionMail(client, ticketRecord)).resolves.toBe(true);
    expect(decision).toHaveBeenCalledWith(client, {
      recipientUserId: 'member-1',
      ticketId: 'ticket-1',
    });
    expect(choice).not.toHaveBeenCalled();
    expect(() => choices.registerAppealDecisionMail(vi.fn())).toThrow('already registered');
  });

  it('등록이 없거나 두 번이면 오류다', async () => {
    const choices = new NotificationMailChoices();
    await expect(choices.wantsMail(client, ticketRecord)).rejects.toThrow('is registered');

    choices.registerSupportTicketMailChoice(vi.fn());
    expect(() => choices.registerSupportTicketMailChoice(vi.fn())).toThrow('already registered');
  });
});
