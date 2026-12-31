import { Module, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { RequiredPortsCheckModule } from '#platform/composition/required-ports-check.module.js';
import {
  SafetyCarryoverSourceRegistry,
  SeasonCarryoverSourceRegistry,
} from '../ports/account-carryover-source.port.js';
import {
  ACCOUNT_DELETION_HOLD_SOURCES,
  RegistrationBlockSourceRegistry,
  type AccountDeletionHoldSource,
} from '../ports/account-deletion-hold-source.port.js';
import { AccountDeletionPortsModule } from '../ports/account-deletion-ports.module.js';
import { AccountDeletionReasonRegistry } from '../ports/account-deletion-reason.port.js';
import { AccountDeletionSeasonRegistry } from '../ports/account-deletion-season.port.js';
import { WithdrawalRequestRegistry } from '../ports/withdrawal-request.port.js';
import {
  SignupSourceEraseRegistry,
  SignupSourceRecordRegistry,
} from '../ports/signup-source.port.js';
import {
  ACCOUNT_DELETION_HOLD_SOURCES_QUERY_PROVIDER,
  AccountDeletionHoldSourcesQuery,
} from './account-deletion-hold-sources.query.js';

const DELETED_AT = new Date('2026-05-24T00:00:00.000Z');
const WINDOW_START = new Date(DELETED_AT.getTime() - 365 * 3 * 24 * 60 * 60 * 1_000);
const INPUT = { userId: 'user-1', deletedAt: DELETED_AT };
const tx = { name: 'deletion transaction' } as never;

const NAMES = ACCOUNT_DELETION_HOLD_SOURCES.map((source) => source.name);
const OTHER_PORTS: readonly Type[] = [
  RegistrationBlockSourceRegistry,
  AccountDeletionSeasonRegistry,
  SafetyCarryoverSourceRegistry,
  SeasonCarryoverSourceRegistry,
  AccountDeletionReasonRegistry,
  WithdrawalRequestRegistry,
  SignupSourceRecordRegistry,
  SignupSourceEraseRegistry,
];
const PORTS: readonly Type[] = [...ACCOUNT_DELETION_HOLD_SOURCES, ...OTHER_PORTS];

async function createApp(options: { holding?: readonly string[]; missing?: string } = {}) {
  const read: string[] = [];
  const hasHoldRecordTx = vi.fn<AccountDeletionHoldSource['hasHoldRecordTx']>();

  @Module({
    imports: [AccountDeletionPortsModule],
    providers: [ACCOUNT_DELETION_HOLD_SOURCES_QUERY_PROVIDER],
  })
  class DeletionModule {}

  const app = await Test.createTestingModule({
    imports: [DeletionModule, RequiredPortsCheckModule],
  }).compile();
  for (const source of ACCOUNT_DELETION_HOLD_SOURCES) {
    if (source.name === options.missing) continue;
    app.get(source, { strict: false }).register({
      hasHoldRecordTx: (...args) => {
        read.push(source.name);
        void hasHoldRecordTx(...args);
        return Promise.resolve(options.holding?.includes(source.name) ?? false);
      },
    });
  }
  for (const port of OTHER_PORTS) {
    if (port.name !== options.missing)
      app.get<{ register(it: object): void }>(port, { strict: false }).register({});
  }
  return {
    app,
    query: app.get(AccountDeletionHoldSourcesQuery, { strict: false }),
    read,
    hasHoldRecordTx,
  };
}

describe('AccountDeletionHoldSourcesQuery', () => {
  it('등록된 원천을 모두 정한 순서로, 받은 transaction과 탈퇴 전 3년 창으로 읽는다', async () => {
    const { query, read, hasHoldRecordTx } = await createApp();

    await expect(query.findHoldSourcesTx(tx, INPUT)).resolves.toEqual({
      disputeOpen: false,
      reportOpen: false,
      enforcementRecord: false,
    });

    expect(read).toEqual([
      'OpenAppealHoldSourceRegistry',
      'OpenReportHoldSourceRegistry',
      'ParticipantEnforcementHoldSourceRegistry',
      'MessageEnforcementHoldSourceRegistry',
      'LedgerEnforcementHoldSourceRegistry',
    ]);
    for (const [client, input] of hasHoldRecordTx.mock.calls) {
      expect(client).toBe(tx);
      expect(input).toEqual({ ...INPUT, since: WINDOW_START });
    }
  });

  it.each([
    ['OpenAppealHoldSourceRegistry', 'disputeOpen'],
    ['OpenReportHoldSourceRegistry', 'reportOpen'],
    ['ParticipantEnforcementHoldSourceRegistry', 'enforcementRecord'],
    ['MessageEnforcementHoldSourceRegistry', 'enforcementRecord'],
    ['LedgerEnforcementHoldSourceRegistry', 'enforcementRecord'],
  ])('%s 하나에만 기록이 있으면 %s만 켠다', async (source, reason) => {
    const { query } = await createApp({ holding: [source] });

    await expect(query.findHoldSourcesTx(tx, INPUT)).resolves.toEqual({
      disputeOpen: false,
      reportOpen: false,
      enforcementRecord: false,
      [reason]: true,
    });
  });

  it('제재 기록은 첫 기록을 찾으면 다음 원천을 읽지 않는다', async () => {
    const { query, read } = await createApp({
      holding: ['ParticipantEnforcementHoldSourceRegistry'],
    });

    await query.findHoldSourcesTx(tx, INPUT);

    expect(read).toEqual(NAMES.slice(0, 3));
  });

  it.each(NAMES)('%s의 구현이 없으면 기록이 없다고 답하지 않고 실패한다', async (missing) => {
    const { query } = await createApp({ missing });

    await expect(query.findHoldSourcesTx(tx, INPUT)).rejects.toThrow(missing);
  });
});

describe('탈퇴 port의 시작 검사', () => {
  it('port가 모두 등록되면 시작한다', async () => {
    const { app } = await createApp();
    await expect(app.init()).resolves.toBeDefined();
    await app.close();
  });

  it.each(PORTS.map((port) => port.name))(
    '%s의 등록이 빠지면 이름을 적고 시작을 멈춘다',
    async (missing) => {
      const { app } = await createApp({ missing });
      await expect(app.init()).rejects.toThrow(`no implementation is registered for: ${missing}`);
    },
  );
});
