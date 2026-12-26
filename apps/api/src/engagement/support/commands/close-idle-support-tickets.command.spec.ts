import { describe, expect, it, vi } from 'vitest';
import type { SupportTicketRepository } from '../repositories/support-ticket.repository.js';
import {
  CloseIdleSupportTicketsCommand,
  SUPPORT_TICKET_AUTO_CLOSE_BATCH_SIZE,
} from './close-idle-support-tickets.command.js';

describe('CloseIdleSupportTicketsCommand', () => {
  it('회원을 14일 기다린 문의를 한 번에 정한 수만큼 닫고 닫은 수를 돌려준다', async () => {
    const closeIdle = vi.fn().mockResolvedValue(7);
    const command = new CloseIdleSupportTicketsCommand({
      closeIdle,
    } as unknown as SupportTicketRepository);
    const now = new Date('2026-12-22T03:00:00.000Z');

    await expect(command.execute(now)).resolves.toEqual({ closedCount: 7 });
    expect(closeIdle).toHaveBeenCalledExactlyOnceWith({
      now,
      cutoff: new Date('2026-12-08T03:00:00.000Z'),
      limit: SUPPORT_TICKET_AUTO_CLOSE_BATCH_SIZE,
    });
  });
});
