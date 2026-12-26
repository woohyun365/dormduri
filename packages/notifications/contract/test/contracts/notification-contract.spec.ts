import { describe, expect, it } from 'vitest';
import {
  NOTIFICATION_TARGET_TYPE_BY_KIND,
  notificationKindSchema,
  notificationPayloadSchemaByKind,
  notificationSchema,
} from '@repo/notifications-contract';
import { sentList, sentSamples } from './notification-samples.js';

const accepts = (value: unknown) => notificationSchema.safeParse(value).success;

// Field names that would carry a member id, a stored column or member writing.
const forbiddenFields = [
  'recipientUserId',
  'actorUserId',
  'userId',
  'sourceType',
  'sourceId',
  'sourceEventKey',
  'email',
  'body',
  'detail',
];

describe('서버가 내보내는 알림', () => {
  it.each(notificationKindSchema.options)('%s 알림을 값 그대로 받는다', (kind) => {
    expect(notificationSchema.parse(sentSamples[kind])).toEqual(sentSamples[kind]);
    expect(notificationPayloadSchemaByKind[kind].parse(sentSamples[kind].payload)).toEqual(
      sentSamples[kind].payload,
    );
    expect(sentSamples[kind].target.type).toBe(NOTIFICATION_TARGET_TYPE_BY_KIND[kind]);
  });

  it.each(sentList)(
    '$kind 알림은 회원 id·저장 칸·본문 칸이 어느 자리에 있어도 거절한다',
    (sent) => {
      for (const field of forbiddenFields) {
        const extra = { [field]: 'value-1' };
        for (const leaked of [
          { ...sent, ...extra },
          { ...sent, target: { ...sent.target, ...extra } },
          { ...sent, payload: { ...sent.payload, ...extra } },
          { ...sent, sender: { ...sent.sender, ...extra } },
        ]) {
          expect([field, accepts(leaked)]).toEqual([field, false]);
        }
      }
    },
  );

  it('schema 어디에도 회원 id 칸이 없다', () => {
    const fields = notificationSchema.options.flatMap((option) => [
      ...Object.keys(option.shape),
      ...Object.keys(option.shape.target.shape),
      ...Object.keys(option.shape.payload.shape),
      ...Object.keys(option.shape.sender.shape),
    ]);

    expect([...new Set(fields)].sort()).toEqual([
      'accountReopened',
      'category',
      'createdAt',
      'displayName',
      'enforcement',
      'id',
      'kind',
      'nickname',
      'occurredAt',
      'outcome',
      'payload',
      'readAt',
      'reason',
      'sender',
      'status',
      'subject',
      'target',
      'type',
    ]);
  });

  it('모르는 종류와 받는 쪽이 만드는 일반 알림 종류는 내보내지 못한다', () => {
    for (const kind of ['UNKNOWN', 'SEASON_ENDED_NOTICE', 'SEASON_SYSTEM_NOTICE', '']) {
      expect([kind, accepts({ ...sentSamples.REPORT_RECEIVED, kind })]).toEqual([kind, false]);
    }
  });

  it('종류와 이동 대상·payload의 짝이 어긋나면 거절한다', () => {
    for (const sent of sentList) {
      for (const other of sentList) {
        if (other.target.type !== sent.target.type) {
          expect(accepts({ ...sent, target: other.target })).toBe(false);
        }
        if (other.kind !== sent.kind) {
          // 해결·닫힘 알림의 payload는 상태와 시각뿐이라, 같은 상태로도 끝나는 답변 알림의 payload로도 맞는다.
          const resolvedInReply =
            sent.kind === 'SUPPORT_TICKET_REPLIED' && other.kind === 'SUPPORT_TICKET_RESOLVED';
          // 닉네임 변경과 프로필 안내의 payload는 둘 다 사유와 시각뿐이다.
          const reasonOnly = ['NICKNAME_ENFORCED', 'PROFILE_FEEDBACK'];
          const sameShape = reasonOnly.includes(sent.kind) && reasonOnly.includes(other.kind);
          expect([sent.kind, other.kind, accepts({ ...sent, payload: other.payload })]).toEqual([
            sent.kind,
            other.kind,
            resolvedInReply || sameShape,
          ]);
        }
      }
    }
  });

  it('payload의 상태·분류·시각이 틀리면 거절한다', () => {
    const { SUPPORT_TICKET_CREATED: created, SUPPORT_TICKET_REPLIED: replied } = sentSamples;
    const { REPORT_RECEIVED: received, SUPPORT_TICKET_RESOLVED: resolved } = sentSamples;
    const { NICKNAME_RESTORED: restored } = sentSamples;
    for (const wrong of [
      { ...created, payload: { ...created.payload, status: 'WAITING_USER' } },
      { ...created, payload: { ...created.payload, category: ' ' } },
      { ...created, payload: { ...created.payload, category: '가'.repeat(65) } },
      { ...replied, payload: { ...replied.payload, status: 'OPEN' } },
      { ...replied, payload: { ...replied.payload, occurredAt: '2026-12-21' } },
      { ...resolved, payload: { ...resolved.payload, status: 'WAITING_USER' } },
      { ...received, payload: { ...received.payload, status: 'RESOLVED' } },
      { ...restored, payload: { ...restored.payload, nickname: '푸른고래' } },
    ]) {
      expect([wrong.payload, accepts(wrong)]).toEqual([wrong.payload, false]);
    }
  });

  it('문의 제목은 문의 알림에만 120자까지 있고 저장하는 payload에는 없다', () => {
    const { SUPPORT_TICKET_REPLIED: replied } = sentSamples;
    expect(accepts({ ...replied, subject: '가'.repeat(120) })).toBe(true);
    expect(accepts({ ...replied, subject: '가'.repeat(121) })).toBe(false);
    expect(accepts({ ...replied, subject: ' ' })).toBe(false);
    expect(accepts({ ...replied, subject: undefined })).toBe(false);
    expect(accepts({ ...sentSamples.REPORT_RECEIVED, subject: '신고 제목' })).toBe(false);
    expect(accepts({ ...sentSamples.CHAT_THREAD_CREATED, subject: '채팅 제목' })).toBe(false);
    expect(
      notificationPayloadSchemaByKind.SUPPORT_TICKET_REPLIED.safeParse({
        ...replied.payload,
        subject: '로그인이 되지 않아요',
      }).success,
    ).toBe(false);
  });

  it('보낸 사람은 세 종류와 비어 있지 않은 표시 이름이다', () => {
    const { REPORT_RECEIVED: sent } = sentSamples;
    for (const type of ['USER', 'OPERATOR', 'SYSTEM']) {
      expect([type, accepts({ ...sent, sender: { ...sent.sender, type } })]).toEqual([type, true]);
    }
    for (const sender of [
      { type: 'ADMIN', displayName: '돔두리' },
      { type: 'SYSTEM', displayName: ' ' },
      { type: 'SYSTEM', displayName: '가'.repeat(81) },
      { type: 'SYSTEM' },
      null,
    ]) {
      expect([sender, accepts({ ...sent, sender })]).toEqual([sender, false]);
    }
  });
});
