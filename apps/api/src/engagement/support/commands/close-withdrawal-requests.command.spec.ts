import { describe, expect, it, vi } from 'vitest';
import type { OpenSupportTicket } from '@repo/support-data-access';
import type { PrismaService } from '#platform/database/prisma.service.js';
import type { SupportTicketRepository } from '../repositories/support-ticket.repository.js';
import { CloseWithdrawalRequestsCommand } from './close-withdrawal-requests.command.js';

const NOW = new Date('2026-12-31T03:00:00.000Z');
const requests: readonly OpenSupportTicket[] = ['first', 'second'].map((id) => ({
  id,
  status: 'OPEN',
  statusChangedAt: new Date('2026-12-30T03:00:00.000Z'),
}));

function setup(closeAsRead: SupportTicketRepository['closeAsRead']) {
  const committed = vi.fn();
  const createMessage = vi.fn().mockResolvedValue(undefined);
  const command = new CloseWithdrawalRequestsCommand(
    {
      getDatabaseNow: vi.fn().mockResolvedValue(NOW),
      runSerializableTransaction: async (work: (tx: unknown) => Promise<void>) => {
        await work('tx');
        committed();
      },
    } as unknown as PrismaService,
    { closeAsRead, createMessage } as unknown as SupportTicketRepository,
  );
  return { committed, createMessage, command };
}

describe('CloseWithdrawalRequestsCommand', () => {
  it('요청마다 회원의 글을 남기고 한 transaction으로 닫는다', async () => {
    const closeAsRead = vi.fn().mockResolvedValue(true);
    const { committed, createMessage, command } = setup(closeAsRead);

    await expect(command.execute({ requesterUserId: 'user-1', requests })).resolves.toBe(true);

    expect(closeAsRead.mock.calls).toEqual(
      requests.map((ticket) => [{ client: 'tx', ticket, now: NOW }]),
    );
    expect(createMessage.mock.calls).toEqual(
      requests.map(({ id }) => [
        {
          client: 'tx',
          ticketId: id,
          senderType: 'USER',
          senderUserId: 'user-1',
          body: '탈퇴 요청을 철회합니다.',
          now: NOW,
        },
      ]),
    );
    expect(committed).toHaveBeenCalledTimes(1);
  });

  it('하나라도 읽은 뒤에 바뀌었으면 transaction을 되돌리고 닫지 않았다고 답한다', async () => {
    const { committed, command } = setup(
      vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false),
    );

    await expect(command.execute({ requesterUserId: 'user-1', requests })).resolves.toBe(false);
    expect(committed).not.toHaveBeenCalled();
  });

  it('다른 오류는 그대로 올린다', async () => {
    const { command } = setup(vi.fn().mockRejectedValue(new Error('db down')));

    await expect(command.execute({ requesterUserId: 'user-1', requests })).rejects.toThrow(
      'db down',
    );
  });
});
