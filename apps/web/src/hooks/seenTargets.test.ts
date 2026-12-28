import { describe, expect, it } from 'vitest';
import { seenInquiry, seenMeasure, seenReport } from './seenTargets';

const at = (minute: number) => `2026-12-28T03:${String(minute).padStart(2, '0')}:00.000Z`;
type Inquiry = Parameters<typeof seenInquiry>[0];
type Message = Inquiry['messages'][number];

const message = (senderType: Message['senderType'], minute: number): Message => ({
  id: `m${minute}`,
  ticketId: 't1',
  senderType,
  createdAt: at(minute),
  body: '글',
});
const inquiry = (messages: readonly Message[], closedAt: string | null = null): Inquiry => ({
  ticket: {
    id: 't1',
    category: 'BUG',
    subject: '문의',
    status: closedAt ? 'RESOLVED' : 'WAITING_OPERATOR',
    relatedEntityId: null,
    appealCategory: null,
    emailReplyConsent: false,
    lastMessageAt: at(30),
    closedAt,
    createdAt: at(1),
    // The member's follow-up and the mail switch move it.
    updatedAt: at(30),
  },
  messages: [...messages],
});

describe('what a page has shown of the thing it opened', () => {
  it.each([
    ['only its sending', inquiry([message('USER', 1)]), at(1)],
    ['the last answer', inquiry([message('OPERATOR', 5), message('OPERATOR', 9)]), at(9)],
    // An answer of minute 20 may have come before the follow-up without being on the page.
    [
      'the answer before a follow-up',
      inquiry([message('OPERATOR', 5), message('USER', 30)]),
      at(5),
    ],
    ['its end without an answer', inquiry([message('USER', 1)], at(12)), at(12)],
  ])('is %s for an inquiry', (_name, shown, through) => {
    expect(seenInquiry(shown)).toEqual({ target: { type: 'SUPPORT_TICKET', id: 't1' }, through });
  });

  it('is the receipt of a report, then its result', () => {
    const report = { id: 'r1', receivedAt: at(1), closedAt: null } as Parameters<
      typeof seenReport
    >[0];
    expect(seenReport(report)).toEqual({ target: { type: 'REPORT', id: 'r1' }, through: at(1) });
    expect(seenReport({ ...report, closedAt: at(8) }).through).toBe(at(8));
  });

  it('is the start of a measure, then everything once it was taken back', () => {
    const measure = { id: 'sanction.e1', createdAt: at(1) } as Parameters<typeof seenMeasure>[0];
    expect(seenMeasure(measure)).toEqual({
      target: { type: 'ENFORCEMENT', id: 'sanction.e1' },
      through: at(1),
    });
    // The page has no time for it: a warning that was taken back has no end.
    const { through } = seenMeasure({ ...measure, closure: 'REVOKED' });
    expect(through > at(59)).toBe(true);
    expect(new Date(through).toISOString()).toBe(through);
  });
});
