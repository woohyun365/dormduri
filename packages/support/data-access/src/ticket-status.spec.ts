import { SupportTicketStatus } from '@repo/database/enums';
import { describe, expect, it } from 'vitest';
import { SupportTicketStateError } from './ticket-state-error.js';
import {
  assertOperatorCanReplySupportTicket,
  assertOperatorCanResolveSupportTicket,
  assertUserCanAppendSupportMessage,
  AUTO_CLOSE_SUPPORT_TICKET_STATUSES,
  isTerminalSupportTicketStatus,
  nextStatusChangedAt,
  OPEN_SUPPORT_TICKET_STATUSES,
} from './ticket-status.js';

const ALL_STATUSES = Object.values(SupportTicketStatus);

function refusal(action: () => unknown): string | null {
  try {
    action();
    return null;
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(SupportTicketStateError);
    return (error as SupportTicketStateError).code;
  }
}

describe('support ticket status policy', () => {
  it('사용자 follow-up은 CLOSED 외 상태를 WAITING_OPERATOR로 전환한다', () => {
    expect(assertUserCanAppendSupportMessage('OPEN')).toBe('WAITING_OPERATOR');
    expect(assertUserCanAppendSupportMessage('WAITING_USER')).toBe('WAITING_OPERATOR');
    expect(assertUserCanAppendSupportMessage('RESOLVED')).toBe('WAITING_OPERATOR');
  });

  it('CLOSED ticket에는 사용자/운영자 메시지를 추가하지 않는다', () => {
    expect(refusal(() => assertUserCanAppendSupportMessage('CLOSED'))).toBe('TICKET_CLOSED');
    expect(refusal(() => assertOperatorCanReplySupportTicket('CLOSED'))).toBe('TICKET_CLOSED');
  });

  it('운영자는 CLOSED 외 모든 상태에 답한다', () => {
    for (const status of ALL_STATUSES.filter((value) => value !== 'CLOSED')) {
      expect(
        refusal(() => assertOperatorCanReplySupportTicket(status)),
        status,
      ).toBeNull();
    }
  });

  it('RESOLVED와 CLOSED를 terminal status로 분류한다', () => {
    expect(isTerminalSupportTicketStatus('RESOLVED')).toBe(true);
    expect(isTerminalSupportTicketStatus('CLOSED')).toBe(true);
    expect(isTerminalSupportTicketStatus('WAITING_OPERATOR')).toBe(false);
  });

  it('열린 status는 terminal이 아닌 status 전부다', () => {
    expect([...OPEN_SUPPORT_TICKET_STATUSES].sort()).toEqual(
      ALL_STATUSES.filter((status) => !isTerminalSupportTicketStatus(status)).sort(),
    );
  });

  it('해결된 문의는 닫을 수 있지만 다시 해결하지 못하고, 닫힌 문의는 어느 쪽도 못 한다', () => {
    const answers = ALL_STATUSES.map((status) => [
      status,
      refusal(() => assertOperatorCanResolveSupportTicket(status, 'RESOLVED')),
      refusal(() => assertOperatorCanResolveSupportTicket(status, 'CLOSED')),
    ]);

    expect(answers).toEqual([
      ['OPEN', null, null],
      ['WAITING_USER', null, null],
      ['WAITING_OPERATOR', null, null],
      ['RESOLVED', 'TICKET_ALREADY_HANDLED', null],
      ['CLOSED', 'TICKET_CLOSED', 'TICKET_CLOSED'],
    ]);
  });

  it('저절로 닫히는 상태는 회원 차례인 둘뿐이고 회원 글이 그 상태를 벗어나게 한다', () => {
    expect([...AUTO_CLOSE_SUPPORT_TICKET_STATUSES].sort()).toEqual(['RESOLVED', 'WAITING_USER']);
    for (const status of AUTO_CLOSE_SUPPORT_TICKET_STATUSES) {
      expect(AUTO_CLOSE_SUPPORT_TICKET_STATUSES).not.toContain(
        assertUserCanAppendSupportMessage(status),
      );
    }
  });

  it('상태를 쓴 시각은 앞 값보다 늘 늦다', () => {
    const previous = new Date('2026-12-22T01:00:00.000Z');

    expect(nextStatusChangedAt(previous, new Date('2026-12-22T01:00:00.001Z'))).toEqual(
      new Date('2026-12-22T01:00:00.001Z'),
    );
    expect(nextStatusChangedAt(previous, previous)).toEqual(new Date('2026-12-22T01:00:00.001Z'));
    expect(nextStatusChangedAt(previous, new Date('2026-12-22T00:59:59.000Z'))).toEqual(
      new Date('2026-12-22T01:00:00.001Z'),
    );
  });
});
