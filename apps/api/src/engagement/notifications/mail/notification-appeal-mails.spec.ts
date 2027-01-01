import type { Prisma } from '@repo/database/client';
import { describe, expect, it, vi } from 'vitest';
import { NotificationAppealMails } from './notification-appeal-mails.js';

const client = {} as Prisma.TransactionClient;
const record = { recipientUserId: 'member-1', targetId: 'ticket-1' } as const;

describe('NotificationAppealMails', () => {
  it.each([true, false])(
    '등록한 읽기 함수에 받는 회원과 문의 id를 넘기고 그 답(%s)을 돌려준다',
    async (goes) => {
      const mails = new NotificationAppealMails();
      const reader = vi.fn().mockResolvedValue(goes);
      mails.register(reader);

      await expect(mails.goesByMail(client, record)).resolves.toBe(goes);
      expect(reader).toHaveBeenCalledExactlyOnceWith(client, {
        recipientUserId: 'member-1',
        ticketId: 'ticket-1',
      });
    },
  );

  it('등록이 없거나 두 번이면 오류다', async () => {
    const mails = new NotificationAppealMails();
    await expect(mails.goesByMail(client, record)).rejects.toThrow('is registered');

    mails.register(vi.fn());
    expect(() => mails.register(vi.fn())).toThrow('already registered');
  });
});
