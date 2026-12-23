import {
  backofficeSupportTicketQueueQuerySchema,
  backofficeSupportTicketQueueResponseSchema,
} from '@repo/shared/backoffice';
import { describe, expect, it } from 'vitest';
import { BackofficeApiError } from '../platform/http/api-error.js';
import { decodeSupportTicketCursor, encodeSupportTicketCursor } from './support-ticket-cursor.js';
import {
  supportTicketQueueOrder,
  supportTicketQueueWhere,
  toSupportTicketQueueResponse,
} from './support-ticket-queue.js';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const OPEN_ONLY = { status: { in: ['OPEN', 'WAITING_USER', 'WAITING_OPERATOR'] } };
const query = (input: Record<string, unknown> = {}) =>
  backofficeSupportTicketQueueQuerySchema.parse(input);
const conditions = (input: Record<string, unknown> = {}) =>
  supportTicketQueueWhere(query(input), NOW).AND;

const row = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  category: 'ACCOUNT' as const,
  status: 'OPEN' as const,
  createdAt: new Date('2026-12-20T01:00:00.000Z'),
  lastMessageAt: new Date('2026-12-20T02:00:00.000Z'),
  appealCategory: null,
  ...overrides,
});

describe('support ticket queue', () => {
  it('reads the open tickets only when it asks who waits and names no status', () => {
    expect(conditions()).toEqual([OPEN_ONLY]);
    expect(conditions({ sort: 'NEWEST', minWaitSeconds: '60' })).toContainEqual(OPEN_ONLY);
    expect(conditions({ sort: 'NEWEST' })).toEqual([]);
    expect(conditions({ status: 'RESOLVED' })).toEqual([{ status: 'RESOLVED' }]);
    expect(
      conditions({ sort: 'NEWEST', category: 'PRIVACY_REQUEST', dueWithinDays: '3' }),
    ).toContainEqual(OPEN_ONLY);
  });

  it('reads only what waits for an operator when asked, and every open ticket when not', () => {
    const waiting = { status: { in: ['OPEN', 'WAITING_OPERATOR'] } };
    expect(conditions({ awaitingOperator: 'true' })).toEqual([waiting]);
    expect(conditions({ awaitingOperator: 'true', sort: 'NEWEST', category: 'BUG' })).toEqual([
      waiting,
      { category: 'BUG' },
    ]);
    expect(conditions({ awaitingOperator: 'false' })).toEqual([OPEN_ONLY]);
  });

  it('keeps a wait exactly as long as asked, and reads a wait longer than the clock as none', () => {
    expect(conditions({ minWaitSeconds: '3600' })).toContainEqual({
      lastMessageAt: { lte: new Date('2026-12-20T11:00:00.000Z') },
    });
    expect(conditions({ minWaitSeconds: String(Number.MAX_SAFE_INTEGER) })).toContainEqual({
      lastMessageAt: { lte: new Date(0) },
    });
  });

  it('orders by the time each sort reads, then by id the same way', () => {
    expect(supportTicketQueueOrder('LONGEST_WAIT')).toEqual([
      { lastMessageAt: 'asc' },
      { id: 'asc' },
    ]);
    expect(supportTicketQueueOrder('NEWEST')).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
    expect(supportTicketQueueOrder('PRIVACY_REQUEST_DUE')).toEqual([
      { createdAt: 'asc' },
      { id: 'asc' },
    ]);
  });

  it('continues after the last row of the page, in the direction of the order', () => {
    const at = new Date('2026-12-19T00:00:00.000Z');
    const cursor = encodeSupportTicketCursor('NEWEST', { at, id: 'ticket-9' });
    expect(conditions({ sort: 'NEWEST', cursor })).toEqual([
      {
        createdAt: { lte: at },
        OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: 'ticket-9' } }],
      },
    ]);
  });

  it('refuses a cursor it did not write or one of another order', () => {
    const written = encodeSupportTicketCursor('NEWEST', { at: NOW, id: 'ticket-1' });
    expect(decodeSupportTicketCursor('NEWEST', written)).toEqual({ at: NOW, id: 'ticket-1' });
    const forged = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    for (const [sort, cursor] of [
      ['LONGEST_WAIT', written],
      ['NEWEST', 'not-a-cursor'],
      ['NEWEST', forged({ sort: 'NEWEST', at: 'yesterday', id: 'ticket-1' })],
      ['NEWEST', forged({ sort: 'NEWEST', at: NOW.toISOString(), id: '' })],
      ['NEWEST', forged({ sort: 'NEWEST', at: NOW.toISOString(), id: 'ticket-1', extra: true })],
    ] as const) {
      expect(() => decodeSupportTicketCursor(sort, cursor), cursor).toThrow(
        expect.objectContaining({ code: 'invalid_request' }) as BackofficeApiError,
      );
    }
  });

  it('answers a page with its cursor, and a deadline for privacy requests only', () => {
    const rows = [
      row('ticket-1'),
      row('ticket-2', { category: 'PRIVACY_REQUEST' }),
      row('ticket-3'),
    ];
    const page = toSupportTicketQueueResponse(rows, { sort: 'LONGEST_WAIT', limit: 2 });
    expect(backofficeSupportTicketQueueResponseSchema.parse(page)).toEqual(page);
    expect(page.items.map(({ id, privacyRequestDueAt }) => [id, privacyRequestDueAt])).toEqual([
      ['ticket-1', null],
      ['ticket-2', '2026-12-30T14:59:59.999Z'],
    ]);
    expect(decodeSupportTicketCursor('LONGEST_WAIT', page.pageInfo.nextCursor!)).toEqual({
      at: new Date('2026-12-20T02:00:00.000Z'),
      id: 'ticket-2',
    });

    const last = toSupportTicketQueueResponse(rows, { sort: 'LONGEST_WAIT', limit: 3 });
    expect(last.pageInfo).toEqual({ hasNextPage: false, nextCursor: null });
  });
});
