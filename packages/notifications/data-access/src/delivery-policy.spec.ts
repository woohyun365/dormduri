import { describe, expect, it, vi } from 'vitest';
import { notificationKindSchema, notifiedEnforcementSchema } from '@repo/notifications-contract';
import { NOTIFICATION_OPT_OUT_BY_KIND, notificationChannels } from './delivery-policy.js';
import { notificationSourceEventKeys } from './source-event-key.js';
import type { NotificationWriterClient } from './writer.js';

describe('알림 종류마다 끌 수 있는지와 보낼 채널', () => {
  it('서비스가 꼭 알려야 하는 알림은 끌 수 없고 회원 사이 상호작용 알림만 끌 수 있다', () => {
    expect(NOTIFICATION_OPT_OUT_BY_KIND).toEqual({
      SUPPORT_TICKET_CREATED: 'mandatory',
      SUPPORT_TICKET_REPLIED: 'mandatory',
      SUPPORT_TICKET_RESOLVED: 'mandatory',
      SUPPORT_APPEAL_RESOLVED: 'mandatory',
      REPORT_RECEIVED: 'mandatory',
      REPORT_RESOLVED: 'mandatory',
      ENFORCEMENT_APPLIED: 'mandatory',
      ENFORCEMENT_LIFTED: 'mandatory',
      NICKNAME_ENFORCED: 'mandatory',
      NICKNAME_RESTORED: 'mandatory',
      PROFILE_FEEDBACK: 'mandatory',
      CHAT_THREAD_CREATED: 'optional',
    });
  });

  it('모든 종류를 알림함으로 보내고, 운영팀 답변과 해결·종료만 메일로도 보낸다', () => {
    expect(
      Object.fromEntries(
        notificationKindSchema.options.map((kind) => [kind, notificationChannels(kind)]),
      ),
    ).toEqual({
      SUPPORT_TICKET_CREATED: ['INBOX'],
      SUPPORT_TICKET_REPLIED: ['INBOX', 'EMAIL'],
      SUPPORT_TICKET_RESOLVED: ['INBOX', 'EMAIL'],
      SUPPORT_APPEAL_RESOLVED: ['INBOX', 'EMAIL'],
      REPORT_RECEIVED: ['INBOX'],
      REPORT_RESOLVED: ['INBOX'],
      ENFORCEMENT_APPLIED: ['INBOX'],
      ENFORCEMENT_LIFTED: ['INBOX'],
      NICKNAME_ENFORCED: ['INBOX'],
      NICKNAME_RESTORED: ['INBOX'],
      PROFILE_FEEDBACK: ['INBOX'],
      CHAT_THREAD_CREATED: ['INBOX'],
    });
  });

  it('조치 고지는 이용 정지와 영구정지만 메일로도 보낸다', () => {
    expect(
      Object.fromEntries(
        notifiedEnforcementSchema.options.map((enforcement) => [
          enforcement,
          notificationChannels('ENFORCEMENT_APPLIED', enforcement),
        ]),
      ),
    ).toEqual({
      WARNING: ['INBOX'],
      CONTENT_RESTRICTION: ['INBOX'],
      SUSPENSION: ['INBOX', 'EMAIL'],
      PERMANENT_BAN: ['INBOX', 'EMAIL'],
      CONTENT_HIDDEN: ['INBOX'],
    });
  });

  it('조치가 풀린 알림은 조치 종류와 관계없이 계정이 다시 열렸을 때만 메일로도 보낸다', () => {
    for (const enforcement of notifiedEnforcementSchema.options) {
      expect(notificationChannels('ENFORCEMENT_LIFTED', enforcement, true)).toEqual([
        'INBOX',
        'EMAIL',
      ]);
      expect(notificationChannels('ENFORCEMENT_LIFTED', enforcement, false)).toEqual(['INBOX']);
    }
    // The other kinds do not look at it.
    expect(notificationChannels('ENFORCEMENT_APPLIED', 'WARNING', true)).toEqual(['INBOX']);
  });

  it('알림함으로 보내지 않는 종류는 아무것도 쓰지 않고 거절한다', async () => {
    vi.resetModules();
    vi.doMock('./delivery-policy.js', () => ({ notificationChannels: () => [] }));
    const { writeNotification } = await import('./writer.js');
    const createManyAndReturn = vi.fn();
    const create = vi.fn();
    const queryRawTyped = vi.fn();

    await expect(
      writeNotification(
        {
          userNotification: { createManyAndReturn },
          notificationOutboxEvent: { create },
          $queryRawTyped: queryRawTyped,
        } as unknown as NotificationWriterClient,
        {
          kind: 'REPORT_RECEIVED',
          recipientUserId: 'member-1',
          sender: { type: 'SYSTEM' },
          sourceEventKey: notificationSourceEventKeys.reportReceived('report-1'),
          targetId: 'report-1',
          payload: { status: 'RECEIVED', occurredAt: '2026-12-22T01:00:00.000Z' },
          occurredAt: new Date('2026-12-22T01:00:00.000Z'),
        },
        { outboxChannel: 'channel-1' },
      ),
    ).rejects.toThrow('REPORT_RECEIVED has no inbox channel');

    vi.doUnmock('./delivery-policy.js');
    expect(createManyAndReturn).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(queryRawTyped).not.toHaveBeenCalled();
  });
});
