import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { MessageEnforcementHoldSourceRegistry } from '#user/account-lifecycle/ports/account-deletion-hold-source.port.js';
import { MessageEnforcementHoldSourceRegistration } from './message-enforcement-hold-source.registration.js';

const SINCE = new Date('2023-05-25T00:00:00.000Z');
const DELETED_AT = new Date('2026-05-24T00:00:00.000Z');
const INPUT = { userId: 'user-1', since: SINCE, deletedAt: DELETED_AT };

describe('MessageEnforcementHoldSourceRegistration', () => {
  it.each([
    ['있으면', { id: 'record-1' }, true],
    ['없으면', null, false],
  ])(
    '기간 안에 운영자가 지운 메시지가 %s 받은 transaction으로 읽어 그대로 답한다',
    async (_, row, expected) => {
      const app = await Test.createTestingModule({
        providers: [MessageEnforcementHoldSourceRegistry, MessageEnforcementHoldSourceRegistration],
      }).compile();
      const findFirst = vi.fn().mockResolvedValue(row);

      await expect(
        app
          .get(MessageEnforcementHoldSourceRegistry)
          .hasHoldRecordTx({ conversationMessage: { findFirst } } as never, INPUT),
      ).resolves.toBe(expected);
      expect(findFirst).toHaveBeenCalledExactlyOnceWith({
        where: {
          senderParticipant: { userId: 'user-1' },
          tombstoneReason: { in: ['MODERATION_POLICY_VIOLATION', 'ADMIN_ACTION'] },
          tombstonedAt: { gte: SINCE },
        },
        select: { id: true },
      });
    },
  );
});
