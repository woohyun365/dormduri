import { describe, expect, it } from 'vitest';
import { backofficeSupportTicketQueueQuerySchema } from '@repo/shared/backoffice';
import { readTicketListAddress, ticketListHref, ticketQueueQuery } from './ticket-list-address';

// The address of the inquiry list and the API query it reads (backoffice-web README §10).

describe('ticketQueueQuery', () => {
  it.each([
    ['the first list', {}, { awaitingOperator: true, sort: 'LONGEST_WAIT' }],
    [
      'one category of it',
      { category: 'BUG' },
      { category: 'BUG', awaitingOperator: true, sort: 'LONGEST_WAIT' },
    ],
    [
      'privacy requests: every open one by its deadline, waiting for the member too',
      { category: 'PRIVACY_REQUEST' },
      { category: 'PRIVACY_REQUEST', sort: 'PRIVACY_REQUEST_DUE' },
    ],
    [
      'waiting for the member',
      { status: 'WAITING_USER' },
      { status: 'WAITING_USER', sort: 'LONGEST_WAIT' },
    ],
    [
      'handled privacy requests',
      { status: 'CLOSED', category: 'PRIVACY_REQUEST', cursor: 'next' },
      { status: 'CLOSED', category: 'PRIVACY_REQUEST', cursor: 'next', sort: 'NEWEST' },
    ],
  ] as const)('reads %s', (_, address, query) => {
    expect(ticketQueueQuery(readTicketListAddress(address))).toEqual(query);
    // The API takes it as the address bar would send it.
    const sent = Object.fromEntries(
      Object.entries(query).map(([key, value]) => [key, String(value)]),
    );
    expect(backofficeSupportTicketQueueQuerySchema.safeParse(sent).error?.issues).toBeUndefined();
  });
});

describe('the address', () => {
  it('opens the first list for a value it does not know', () => {
    expect(readTicketListAddress({ status: 'OPEN' })).toEqual({});
    expect(readTicketListAddress({ category: 'NOPE', status: 'CLOSED' })).toEqual({});
    expect(readTicketListAddress({ other: '1', status: 'CLOSED' })).toEqual({ status: 'CLOSED' });
  });

  it('keeps privacy requests waiting for the member in the open list', () => {
    expect(readTicketListAddress({ status: 'WAITING_USER', category: 'PRIVACY_REQUEST' })).toEqual({
      category: 'PRIVACY_REQUEST',
    });
  });

  it('writes only what is chosen', () => {
    expect(ticketListHref({})).toBe('/support');
    expect(ticketListHref({ status: 'RESOLVED', category: 'BUG', cursor: 'a+b' })).toBe(
      '/support?status=RESOLVED&category=BUG&cursor=a%2Bb',
    );
  });
});
