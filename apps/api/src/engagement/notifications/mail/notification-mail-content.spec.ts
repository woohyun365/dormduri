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
        '답변 내용은 로그인 후 확인해 주세요.',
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

describe('이의 결과 메일', () => {
  it('검토를 마쳤다는 문장과 이의 link만 담고 어떤 결정인지는 담지 않는다', () => {
    const mail = renderNotificationMail({ kind: 'SUPPORT_APPEAL_RESOLVED', ticketId: TICKET_ID });

    expect(mail.subject).toBe('[돔두리] 이의 신청 결과를 안내해 드립니다');
    expect(mail.text).toBe(
      [
        '보내 주신 이의 신청의 검토를 마쳤습니다.',
        '',
        `결과 확인하기: ${URL}`,
        '',
        '결과와 답변은 로그인 후 확인해 주세요.',
        '',
        '--',
        'dormduri.com',
      ].join('\n'),
    );
    expect(mail.html).toContain(`href="${URL}"`);
    expect(mail.html).toContain('이의 신청 결과를 안내해 드립니다');
  });
});

describe('이용 정지 메일', () => {
  const until = new Date('2027-01-15T06:00:00.000Z');

  it.each([
    [
      '끝나는 시각이 있는 정지',
      { kind: 'SUSPENSION', until },
      '계정 이용이 정지되었습니다',
      [
        '운영 정책에 따라 계정 이용이 정지되었습니다.',
        '2027년 1월 15일 오후 3:00까지 이용이 정지됩니다.',
      ],
    ],
    [
      '끝을 정하지 않은 정지',
      { kind: 'SUSPENSION', until: null },
      '계정 이용이 정지되었습니다',
      [
        '운영 정책에 따라 계정 이용이 정지되었습니다.',
        '정지 해제 시점은 운영팀 검토 후 안내해 드립니다.',
      ],
    ],
    [
      '영구정지',
      { kind: 'PERMANENT_BAN' },
      '계정이 영구 이용 정지되었습니다',
      ['운영 정책에 따라 계정이 영구 이용 정지되었습니다.'],
    ],
  ] as const)(
    '%s 메일은 종류와 풀리는 때를 말하고 로그인으로 잇는다',
    (_name, measure, title, lines) => {
      const mail = renderNotificationMail({ kind: 'ENFORCEMENT_APPLIED', measure });

      expect(mail.subject).toBe(`[돔두리] ${title}`);
      expect(mail.text).toBe(
        [
          ...lines,
          '',
          '로그인하고 이유 보기: https://dormduri.com/login?next=%2Frestricted',
          '',
          '이의 신청은 로그인 후 할 수 있습니다.',
          '로그인할 수 없으면 고객센터(dormduri.com/support)에 적힌 이메일로 알려 주세요.',
          '',
          '--',
          'dormduri.com',
        ].join('\n'),
      );
      expect(mail.html).toContain('href="https://dormduri.com/login?next=%2Frestricted"');
      for (const line of lines) expect(mail.html).toContain(line);
    },
  );
});

describe('계정이 다시 열린 메일', () => {
  it('다시 이용할 수 있다는 문장과 서비스 첫 화면만 담고 조치와 이유는 담지 않는다', () => {
    const mail = renderNotificationMail({ kind: 'ENFORCEMENT_LIFTED' });

    expect(mail.subject).toBe('[돔두리] 계정을 다시 이용할 수 있습니다');
    expect(mail.text).toBe(
      [
        '계정 이용 제한이 해제되어 서비스를 다시 이용할 수 있습니다.',
        '',
        '돔두리 열기: https://dormduri.com',
        '',
        '--',
        'dormduri.com',
      ].join('\n'),
    );
    expect(mail.html).toContain('계정을 다시 이용할 수 있습니다');
    expect(mail.html).not.toContain('정지');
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
