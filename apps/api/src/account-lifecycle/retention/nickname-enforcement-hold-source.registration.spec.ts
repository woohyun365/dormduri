import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { NicknameEnforcementHoldSourceRegistry } from '../ports/account-deletion-hold-source.port.js';
import { NicknameEnforcementHoldSourceRegistration } from './nickname-enforcement-hold-source.registration.js';

const SINCE = new Date('2023-05-25T00:00:00.000Z');
const DELETED_AT = new Date('2026-05-24T00:00:00.000Z');
const INPUT = { userId: 'user-1', since: SINCE, deletedAt: DELETED_AT };

describe('NicknameEnforcementHoldSourceRegistration', () => {
  it.each([
    ['있으면', { id: 'record-1' }, true],
    ['없으면', null, false],
  ])(
    '기간 안에 정책 집행으로 바뀐 닉네임이 %s 받은 transaction으로 읽어 그대로 답한다',
    async (_, row, expected) => {
      const app = await Test.createTestingModule({
        providers: [
          NicknameEnforcementHoldSourceRegistry,
          NicknameEnforcementHoldSourceRegistration,
        ],
      }).compile();
      const findFirst = vi.fn().mockResolvedValue(row);

      await expect(
        app
          .get(NicknameEnforcementHoldSourceRegistry)
          .hasHoldRecordTx(
            { userDisplayIdentityNicknameChangeEvent: { findFirst } } as never,
            INPUT,
          ),
      ).resolves.toBe(expected);
      expect(findFirst).toHaveBeenCalledExactlyOnceWith({
        where: { userId: 'user-1', source: 'POLICY_ENFORCEMENT', changedAt: { gte: SINCE } },
        select: { id: true },
      });
    },
  );
});
