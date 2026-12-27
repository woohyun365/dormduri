import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAccountCarryoverTx,
  linkAccountCarryoversTx,
} from '#compliance/retention/account-carryovers/account-carryover.repository.js';
import {
  SafetyCarryoverSourceRegistry,
  SeasonCarryoverSourceRegistry,
} from '../ports/account-carryover-source.port.js';
import { AccountRejoinService } from './account-rejoin.service.js';

vi.mock('#compliance/retention/account-carryovers/account-carryover.repository.js', () => ({
  createAccountCarryoverTx: vi.fn(),
  linkAccountCarryoversTx: vi.fn(),
}));

const NOW = new Date('2027-02-01T00:00:00.000Z');
const tx = {} as never;

describe('AccountRejoinService', () => {
  const safety = { hasRecordTx: vi.fn(), carryTx: vi.fn() };
  const season = { hasRecordTx: vi.fn(), carryTx: vi.fn() };
  const safetyRegistry = new SafetyCarryoverSourceRegistry();
  safetyRegistry.register(safety);
  const seasonRegistry = new SeasonCarryoverSourceRegistry();
  seasonRegistry.register(season);
  const service = new AccountRejoinService(safetyRegistry, seasonRegistry);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['열린 신고', true, false, false, 1],
    ['제재나 차단', false, true, false, 1],
    ['시즌 철회', false, false, true, 1],
    ['아무것도 없음', false, false, false, 0],
  ])('탈퇴할 때 %s: 이을 것이 하나라도 있을 때만 남긴다', async (_, reportOpen, a, b, times) => {
    safety.hasRecordTx.mockResolvedValue(a);
    season.hasRecordTx.mockResolvedValue(b);

    await service.leaveCarryoverTx(tx, {
      userId: 'old',
      email: 'member@kangwon.ac.kr',
      withdrawnAt: NOW,
      reportOpen,
    });

    expect(createAccountCarryoverTx).toHaveBeenCalledTimes(times);
    if (times) {
      expect(createAccountCarryoverTx).toHaveBeenCalledWith(tx, {
        withdrawnUserId: 'old',
        email: 'member@kangwon.ac.kr',
        withdrawnAt: NOW,
      });
    }
  });

  it.each([[['old', 'older']], [[]]])(
    '가입할 때 앞 계정이 %j이어도 두 원천에 같은 차례로 넘긴다',
    async (withdrawnUserIds) => {
      vi.mocked(linkAccountCarryoversTx).mockResolvedValue(withdrawnUserIds);

      await service.carryOverTx(tx, { userId: 'new', email: 'member@kangwon.ac.kr', now: NOW });

      const carried = { withdrawnUserIds, userId: 'new', now: NOW };
      expect(safety.carryTx).toHaveBeenCalledExactlyOnceWith(tx, carried);
      expect(season.carryTx).toHaveBeenCalledExactlyOnceWith(tx, carried);
    },
  );
});
