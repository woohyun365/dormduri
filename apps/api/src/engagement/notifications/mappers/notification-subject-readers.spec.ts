import { describe, expect, it, vi } from 'vitest';
import { NotificationSubjectReaders } from './notification-subject-readers.js';

const client = {} as never;

function record(
  targetType: 'SUPPORT_TICKET' | 'REPORT' | 'CHAT_THREAD',
  targetId: string,
  recipientUserId = 'user-b',
) {
  return { recipientUserId, targetType, targetId };
}

describe('NotificationSubjectReaders', () => {
  it('문의 알림이 없으면 reader를 부르지 않고 빈 제목을 돌려준다', async () => {
    const readers = new NotificationSubjectReaders();

    await expect(readers.read(client, [record('CHAT_THREAD', 'thread-1')])).resolves.toEqual(
      new Map(),
    );
  });

  it('문의 알림의 받는 회원과 문의만 등록된 reader에 한 번에 넘긴다', async () => {
    const readers = new NotificationSubjectReaders();
    const reader = vi.fn().mockResolvedValue(new Map([['ticket-1', '제목']]));
    readers.registerSupportTicketSubjects(reader);

    await expect(
      readers.read(client, [
        record('SUPPORT_TICKET', 'ticket-1'),
        record('CHAT_THREAD', 'thread-1'),
        record('SUPPORT_TICKET', 'ticket-2', 'user-c'),
      ]),
    ).resolves.toEqual(new Map([['ticket-1', '제목']]));
    expect(reader.mock.calls).toEqual([
      [
        client,
        [
          { recipientUserId: 'user-b', ticketId: 'ticket-1' },
          { recipientUserId: 'user-c', ticketId: 'ticket-2' },
        ],
      ],
    ]);
  });

  it('reader가 등록되지 않았으면 문의 알림을 제목 없이 내보내지 않고 실패한다', async () => {
    const readers = new NotificationSubjectReaders();

    await expect(readers.read(client, [record('SUPPORT_TICKET', 'ticket-1')])).rejects.toThrow(
      'No reader of support ticket subjects is registered',
    );
  });

  it('reader를 두 번 등록하지 않는다', () => {
    const readers = new NotificationSubjectReaders();
    readers.registerSupportTicketSubjects(vi.fn());

    expect(() => readers.registerSupportTicketSubjects(vi.fn())).toThrow(
      'A reader of support ticket subjects is already registered',
    );
  });

  it('신고 알림의 받는 회원과 신고만 등록된 reader에 한 번에 넘긴다', async () => {
    const readers = new NotificationSubjectReaders();
    const names = new Map([
      ['report-1', { targetType: 'PROFILE', targetNickname: '바쁜 수달', targetWithdrawn: false }],
    ]);
    const reader = vi.fn().mockResolvedValue(names);
    readers.registerReportNames(reader);

    await expect(readers.readReportNames([record('CHAT_THREAD', 'thread-1')])).resolves.toEqual(
      new Map(),
    );
    expect(reader).not.toHaveBeenCalled();
    await expect(
      readers.readReportNames([record('REPORT', 'report-1'), record('SUPPORT_TICKET', 'ticket-1')]),
    ).resolves.toBe(names);
    expect(reader.mock.calls).toEqual([[[{ recipientUserId: 'user-b', reportId: 'report-1' }]]]);
  });

  it('신고 이름 reader가 없으면 실패하고 두 번 등록하지 않는다', async () => {
    const readers = new NotificationSubjectReaders();
    await expect(readers.readReportNames([record('REPORT', 'report-1')])).rejects.toThrow(
      'No reader of report names is registered',
    );

    readers.registerReportNames(vi.fn());
    expect(() => readers.registerReportNames(vi.fn())).toThrow(
      'A reader of report names is already registered',
    );
  });
});
