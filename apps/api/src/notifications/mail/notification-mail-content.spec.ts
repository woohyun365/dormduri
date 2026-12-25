import { notificationKindSchema, notifiedEnforcementSchema } from '@repo/notifications-contract';
import { notificationChannels } from '@repo/notifications-data-access';
import { describe, expect, it } from 'vitest';
import {
  isNotificationMailKind,
  renderNotificationMail,
  supportTicketUrl,
} from './notification-mail-content.js';

const occurredAt = '2026-12-23T01:00:00.000Z';
const TICKET_ID = '0f8b6a52-3f0e-4c55-9f0a-2f4c1f1f7a10';
const URL = `https://dormduri.com/support/inquiries/${TICKET_ID}`;

describe('문의 답변·해결 메일', () => {
  it.each([
    [
      '답변',
      'SUPPORT_TICKET_REPLIED',
      'WAITING_USER',
      '[돔두리] 문의에 답변이 왔어요',
      '남겨 주신 문의에 운영팀이 답변했어요.',
    ],
    [
      '답변과 함께 해결',
      'SUPPORT_TICKET_REPLIED',
      'RESOLVED',
      '[돔두리] 문의에 답변이 왔어요',
      '남겨 주신 문의에 운영팀이 답변하고 처리를 마쳤어요.',
    ],
    [
      '답변과 함께 닫음',
      'SUPPORT_TICKET_REPLIED',
      'CLOSED',
      '[돔두리] 문의에 답변이 왔어요',
      '남겨 주신 문의에 운영팀이 답변하고 처리를 마쳤어요.',
    ],
    [
      '답변 없이 해결',
      'SUPPORT_TICKET_RESOLVED',
      'RESOLVED',
      '[돔두리] 문의 처리가 끝났어요',
      '남겨 주신 문의를 운영팀이 확인하고 처리를 마쳤어요.',
    ],
    [
      '답변 없이 닫음',
      'SUPPORT_TICKET_RESOLVED',
      'CLOSED',
      '[돔두리] 문의 처리가 끝났어요',
      '남겨 주신 문의를 운영팀이 확인하고 처리를 마쳤어요.',
    ],
  ] as const)('%s 메일은 상태 문장과 문의 link를 담는다', (_name, kind, status, subject, line) => {
    const mail = renderNotificationMail({
      kind,
      payload: { status, occurredAt },
      ticketId: TICKET_ID,
    });

    expect(mail.subject).toBe(subject);
    expect(mail.text).toBe(
      [
        line,
        '',
        `문의 확인하기: ${URL}`,
        '',
        '개인정보를 지키려고 문의와 답변 내용은 메일에 담지 않아요.',
        // A closed ticket has no switch on its page.
        status === 'CLOSED'
          ? "'답변을 메일로도 받기'를 켠 문의라서 보냈어요."
          : "'답변을 메일로도 받기'를 켠 문의라서 보냈어요. 문의 화면에서 언제든 끌 수 있어요.",
        '',
        '--',
        'dormduri.com',
      ].join('\n'),
    );
    expect(mail.html).toContain(`href="${URL}"`);
    expect(mail.html).toContain(line);
  });

  it('알림 payload의 모양이 다르면 메일을 만들지 않는다', () => {
    expect(() =>
      renderNotificationMail({
        kind: 'SUPPORT_TICKET_REPLIED',
        payload: { status: 'WAITING_USER', occurredAt, body: '답변 원문' },
        ticketId: TICKET_ID,
      }),
    ).toThrow();
  });

  it('link는 문의 id를 한 경로 조각으로만 넣는다', () => {
    expect(supportTicketUrl('../a?b#c')).toBe(
      'https://dormduri.com/support/inquiries/..%2Fa%3Fb%23c',
    );
  });

  it('접수·신고·채팅 알림은 메일 종류가 아니다', () => {
    expect(isNotificationMailKind('SUPPORT_TICKET_CREATED')).toBe(false);
    expect(isNotificationMailKind('REPORT_RECEIVED')).toBe(false);
    expect(isNotificationMailKind('CHAT_THREAD_CREATED')).toBe(false);
  });
});

describe('이용 제한 메일', () => {
  it('이용이 제한됐다는 문장과 고객센터 link만 담고 조치·사유·기간은 담지 않는다', () => {
    const mail = renderNotificationMail({ kind: 'ENFORCEMENT_APPLIED' });

    expect(mail.subject).toBe('[돔두리] 계정 이용이 제한됐어요');
    expect(mail.text).toBe(
      [
        '운영 정책에 따라 계정 이용이 제한됐어요.',
        '',
        '고객센터 열기: https://dormduri.com/support',
        '',
        '개인정보를 지키려고 자세한 내용은 메일에 담지 않아요.',
        '',
        '--',
        'dormduri.com',
      ].join('\n'),
    );
    expect(mail.html).toContain('href="https://dormduri.com/support"');
  });
});

describe('계정이 다시 열린 메일', () => {
  it('다시 로그인할 수 있다는 문장과 고객센터 link만 담고 조치와 이유는 담지 않는다', () => {
    const mail = renderNotificationMail({ kind: 'ENFORCEMENT_LIFTED' });

    expect(mail.subject).toBe('[돔두리] 계정을 다시 이용할 수 있어요');
    expect(mail.text).toBe(
      [
        '계정 이용 제한이 풀려 다시 로그인할 수 있어요.',
        '',
        '고객센터 열기: https://dormduri.com/support',
        '',
        '개인정보를 지키려고 자세한 내용은 메일에 담지 않아요.',
        '',
        '--',
        'dormduri.com',
      ].join('\n'),
    );
    expect(mail.html).toContain('계정을 다시 이용할 수 있어요');
    expect(mail.html).not.toContain('제한됐어요');
  });
});

// Two places name the kinds that go by mail: the writer's channel decision makes the mail row, and the words here send it.
describe('메일로 보내는 종류', () => {
  it('대기 행을 만드는 채널 판단과 문안이 있는 종류가 같다', () => {
    const mailed = notificationKindSchema.options.filter((kind) =>
      [undefined, ...notifiedEnforcementSchema.options].some((enforcement) =>
        [false, true].some((accountReopened) =>
          notificationChannels(kind, enforcement, accountReopened).includes('EMAIL'),
        ),
      ),
    );

    expect(notificationKindSchema.options.filter(isNotificationMailKind)).toEqual(mailed);
  });
});
