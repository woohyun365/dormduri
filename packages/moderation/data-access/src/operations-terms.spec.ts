import { describe, expect, it, vi } from 'vitest';
import {
  createOperationsTerm,
  listModerationTerms,
  updateOperationsTerm,
  type ModerationTermRow,
  type OperationsTermsClient,
} from './operations-terms.js';

const READ_AT = new Date('2026-12-23T00:00:00.000Z');
const ROW: ModerationTermRow = {
  id: 'term-1',
  term: '나쁜 말',
  category: 'BLOCKED_TEXT',
  matchMode: 'INCLUDES',
  surface: 'ALL',
  source: 'OPERATIONS',
  isActive: true,
  createdAt: READ_AT,
  updatedAt: READ_AT,
};
const CHANGE = {
  id: ROW.id,
  category: ROW.category,
  expectedUpdatedAt: READ_AT,
  matchMode: 'EXACT',
  surface: 'NICKNAME',
  isActive: false,
} as const;

function client(options: { read?: ModerationTermRow | null; changed?: number } = {}) {
  const model = {
    findMany: vi.fn(() => Promise.resolve([ROW])),
    create: vi.fn(() => Promise.resolve(ROW)),
    findUnique: vi.fn(() => Promise.resolve(options.read === undefined ? ROW : options.read)),
    findUniqueOrThrow: vi.fn(() => Promise.resolve({ ...ROW, isActive: false })),
    updateMany: vi.fn((_change: { data: { updatedAt: Date } }) =>
      Promise.resolve({ count: options.changed ?? 1 }),
    ),
  };
  return { tx: { moderationTerm: model } as unknown as OperationsTermsClient, model };
}

describe('listModerationTerms', () => {
  it('찾는 말을 판정할 때처럼 정규화하고 새 항목부터 읽는다', async () => {
    const { tx, model } = client();
    await listModerationTerms(tx, { text: ' 나쁜-말 ', active: false }, { after: null, limit: 3 });
    expect(model.findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: { normalizedTerm: { contains: '나쁜말' }, isActive: false },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 3,
      }),
    );
  });

  it('다음 쪽은 같은 시각이면 id가 앞선 행부터 읽는다', async () => {
    const { tx, model } = client();
    await listModerationTerms(tx, {}, { after: { time: READ_AT, id: 'term-5' }, limit: 3 });
    expect(model.findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: {
          createdAt: { lte: READ_AT },
          OR: [{ createdAt: { lt: READ_AT } }, { createdAt: READ_AT, id: { lt: 'term-5' } }],
        },
      }),
    );
  });
});

describe('createOperationsTerm', () => {
  it('운영 원천으로 넣고 정규화한 말을 함께 적는다', async () => {
    const { tx, model } = client();
    const input = {
      term: '나쁜 말',
      category: 'BLOCKED_TEXT',
      matchMode: 'INCLUDES',
      surface: 'ALL',
    } as const;
    await createOperationsTerm(tx, input, READ_AT);
    expect(model.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        data: expect.objectContaining({
          ...input,
          normalizedTerm: '나쁜말',
          source: 'OPERATIONS',
          updatedAt: READ_AT,
        }) as unknown,
      }),
    );
  });
});

describe('updateOperationsTerm', () => {
  it('없는 항목은 not_found다', async () => {
    await expect(updateOperationsTerm(client({ read: null }).tx, CHANGE, READ_AT)).resolves.toEqual(
      { outcome: 'not_found' },
    );
  });

  it.each([
    ['기본 사전 항목', { source: 'REFERENCE' }],
    ['분류가 다른 항목', { category: 'RESERVED_NICKNAME' }],
    ['읽은 뒤 저장된 항목', { updatedAt: new Date(READ_AT.getTime() + 1) }],
  ] as const)('%s이면 바꾸지 않고 conflict다', async (_name, read) => {
    const { tx, model } = client({ read: { ...ROW, ...read } });
    await expect(updateOperationsTerm(tx, CHANGE, READ_AT)).resolves.toEqual({
      outcome: 'conflict',
    });
    expect(model.updateMany).not.toHaveBeenCalled();
  });

  it('읽은 뒤 바뀌어 고친 행이 없으면 conflict다', async () => {
    await expect(updateOperationsTerm(client({ changed: 0 }).tx, CHANGE, READ_AT)).resolves.toEqual(
      { outcome: 'conflict' },
    );
  });

  it('시계가 그대로여도 수정 시각은 앞으로 간다', async () => {
    const { tx, model } = client();
    await expect(updateOperationsTerm(tx, CHANGE, READ_AT)).resolves.toMatchObject({
      outcome: 'updated',
    });
    expect(model.updateMany.mock.calls[0]?.[0].data).toEqual({
      matchMode: 'EXACT',
      surface: 'NICKNAME',
      isActive: false,
      updatedAt: new Date(READ_AT.getTime() + 1),
    });
  });
});
