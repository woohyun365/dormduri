import { describe, expect, it } from 'vitest';
import { notificationSourceEventKeys } from './source-event-key.js';

describe('notificationSourceEventKeys', () => {
  it('사건마다 다른 키를 만든다', () => {
    const changedAt = new Date('2026-12-22T01:00:00.000Z');
    const keys = [
      notificationSourceEventKeys.supportTicketCreated('ticket-1'),
      notificationSourceEventKeys.supportTicketReplied('message-1'),
      notificationSourceEventKeys.supportTicketStatusChanged({
        ticketId: 'ticket-1',
        status: 'RESOLVED',
        changedAt,
      }),
      notificationSourceEventKeys.supportTicketStatusChanged({
        ticketId: 'ticket-1',
        status: 'CLOSED',
        changedAt,
      }),
      notificationSourceEventKeys.supportTicketStatusChanged({
        ticketId: 'ticket-1',
        status: 'RESOLVED',
        changedAt: new Date('2026-12-23T01:00:00.000Z'),
      }),
      notificationSourceEventKeys.supportAppealDecided('ticket-1'),
      notificationSourceEventKeys.reportReceived('ticket-1'),
      notificationSourceEventKeys.reportResolved('ticket-1'),
      notificationSourceEventKeys.enforcementApplied('sanction.ticket-1'),
      notificationSourceEventKeys.enforcementApplied('content-measure.ticket-1'),
      notificationSourceEventKeys.enforcementApplied('content-measure.measure-1'),
      notificationSourceEventKeys.enforcementLifted('content-measure.measure-1'),
      notificationSourceEventKeys.nicknameEnforced('content-measure.measure-1'),
      notificationSourceEventKeys.nicknameRestored('content-measure.measure-1'),
      notificationSourceEventKeys.chatThreadCreated('ticket-1'),
    ];

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('같은 사건은 같은 키다', () => {
    const changedAt = new Date('2026-12-22T01:00:00.000Z');

    expect(
      notificationSourceEventKeys.supportTicketStatusChanged({
        ticketId: 'ticket-1',
        status: 'RESOLVED',
        changedAt,
      }),
    ).toBe(
      notificationSourceEventKeys.supportTicketStatusChanged({
        ticketId: 'ticket-1',
        status: 'RESOLVED',
        changedAt: new Date(changedAt.getTime()),
      }),
    );
  });

  it('비었거나 구분자가 든 id로는 키를 만들지 않는다', () => {
    expect(() => notificationSourceEventKeys.reportReceived('')).toThrow();
    expect(() => notificationSourceEventKeys.supportTicketReplied('message:1')).toThrow();
  });
});
