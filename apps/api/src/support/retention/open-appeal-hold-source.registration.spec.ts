import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { OpenAppealHoldSourceRegistry } from '../../account-lifecycle/ports/account-deletion-hold-source.port.js';
import { OpenAppealHoldSourceRegistration } from './open-appeal-hold-source.registration.js';

const SINCE = new Date('2023-05-25T00:00:00.000Z');
const DELETED_AT = new Date('2026-05-24T00:00:00.000Z');
const INPUT = { userId: 'user-1', since: SINCE, deletedAt: DELETED_AT };

describe('OpenAppealHoldSourceRegistration', () => {
  it.each([
    ['있으면', { id: 'record-1' }, true],
    ['없으면', null, false],
  ])(
    '답이 끝나지 않은 이의 신청이 %s 받은 transaction으로 읽어 그대로 답한다',
    async (_, row, expected) => {
      const app = await Test.createTestingModule({
        providers: [OpenAppealHoldSourceRegistry, OpenAppealHoldSourceRegistration],
      }).compile();
      const findFirst = vi.fn().mockResolvedValue(row);

      await expect(
        app
          .get(OpenAppealHoldSourceRegistry)
          .hasHoldRecordTx({ supportTicket: { findFirst } } as never, INPUT),
      ).resolves.toBe(expected);
      expect(findFirst).toHaveBeenCalledExactlyOnceWith({
        where: {
          requesterUserId: 'user-1',
          category: 'APPEAL',
          status: { in: ['OPEN', 'WAITING_USER', 'WAITING_OPERATOR'] },
        },
        select: { id: true },
      });
    },
  );
});
