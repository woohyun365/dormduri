import { describe, expect, it } from 'vitest';
import {
  formatExpiresIn,
  formatLegalNoticeDate,
  splitChangeSummary,
  subjectParticle,
  type AuthMailInput,
} from './auth-mail-content.js';
import { MAIL_SITE_LABEL } from '../../platform/mail/mail-content.js';
import { renderAuthMail } from './auth-mail-render.js';

const CODE = '482913';
const verificationKinds = [
  'SIGNUP_VERIFICATION',
  'PASSWORD_RESET_VERIFICATION',
  'PASSWORD_CHANGE_VERIFICATION',
  'RECOVERY_EMAIL_VERIFICATION',
  'FIND_EMAIL_VERIFICATION',
] as const;
const authMailInputs: AuthMailInput[] = [
  { kind: 'SIGNUP_VERIFICATION', code: CODE, expiresInSeconds: 600 },
  { kind: 'PASSWORD_RESET_VERIFICATION', code: CODE, expiresInSeconds: 600 },
  { kind: 'PASSWORD_CHANGE_VERIFICATION', code: CODE, expiresInSeconds: 600 },
  { kind: 'RECOVERY_EMAIL_VERIFICATION', code: CODE, expiresInSeconds: 600 },
  { kind: 'FIND_EMAIL_VERIFICATION', code: CODE, expiresInSeconds: 600 },
  { kind: 'PASSWORD_CHANGED' },
];
const revisionNotice = {
  kind: 'LEGAL_REVISION_NOTICE',
  documentName: '개인정보 처리방침',
  appliesFrom: '2026-06-22',
  changeSummary:
    '처리 위탁 항목을 정리했습니다. 주요 변경: 발송 결과 알림 위탁을 더했다. 국외 이전 항목을 더했다.',
  versionUrl: 'https://dormduri.com/legal/privacy/2026-06-22?status=scheduled&ref=mail',
} as const satisfies AuthMailInput;

function preheaderOf(html: string): string {
  const match = /<div style="display:none;max-height:0;overflow:hidden;">([^<]*)<\/div>/u.exec(
    html,
  );
  expect(match, 'preheader block').not.toBeNull();
  return match?.[1] ?? '';
}

function linksOf(html: string): string[] {
  return [...html.matchAll(/<a\s[^>]*href="([^"]*)"/gu)].map((match) => match[1] ?? '');
}

describe('renderAuthMail', () => {
  it.each(verificationKinds)(
    '%s puts the code and expiry in the HTML card and the text part',
    (kind) => {
      const mail = renderAuthMail({ kind, code: CODE, expiresInSeconds: 600 });

      expect(mail.html).toContain(`>${CODE}</p>`);
      expect(mail.html).toContain('만료 시간: 10분');
      expect(mail.text).toContain(`인증 코드: ${CODE}`);
      expect(mail.text).toContain('만료 시간: 10분');
    },
  );

  // The confirmed words of each code mail (the change mail's are in AU-R157): subject line, title, first line and the
  // safety line, in the HTML and the text part alike.
  it.each([
    [
      'SIGNUP_VERIFICATION',
      '[돔두리] 이메일 인증 코드',
      '이메일 인증 코드',
      '돔두리 이메일 인증 코드입니다.',
      '본인이 요청하지 않았다면 이 메일을 무시해 주세요.',
    ],
    [
      'PASSWORD_RESET_VERIFICATION',
      '[돔두리] 비밀번호 재설정 인증 코드',
      '비밀번호 재설정 인증 코드',
      '돔두리 비밀번호 재설정 인증 코드입니다.',
      '본인이 요청하지 않았다면 이 메일을 무시해 주세요.',
    ],
    [
      'PASSWORD_CHANGE_VERIFICATION',
      '[돔두리] 비밀번호 변경 인증 코드',
      '비밀번호 변경 인증 코드',
      '돔두리 비밀번호 변경 인증 코드입니다.',
      '본인이 요청하지 않았다면 다른 사람이 계정에 로그인했을 수 있어요. 로그인한 기기를 확인하고 비밀번호를 바꿔 주세요.',
    ],
    [
      'RECOVERY_EMAIL_VERIFICATION',
      '[돔두리] 복구 이메일 인증 코드',
      '복구 이메일 인증 코드',
      '돔두리 복구 이메일 인증 코드입니다.',
      '본인이 요청하지 않았다면 이 메일을 무시해 주세요. 코드를 입력하지 않으면 이 주소는 등록되지 않아요.',
    ],
    [
      'FIND_EMAIL_VERIFICATION',
      '[돔두리] 이메일 찾기 인증 코드',
      '이메일 찾기 인증 코드',
      '돔두리 이메일 찾기 인증 코드입니다.',
      '본인이 요청하지 않았다면 이 메일을 무시해 주세요.',
    ],
  ] as const)('%s carries its confirmed words', (kind, subject, title, lead, safety) => {
    const mail = renderAuthMail({ kind, code: CODE, expiresInSeconds: 600 });

    expect(mail.subject).toBe(subject);
    expect(mail.html).toContain(`>${title}</p>`);
    expect(mail.html).toContain(`>${lead}</p>`);
    expect(mail.html).toContain(`>${safety}</p>`);
    expect(mail.text.startsWith(`${lead}\n`)).toBe(true);
    expect(mail.text).toContain(safety);
    expect(preheaderOf(mail.html)).toBe(`${lead} 만료 시간: 10분`);
  });

  it.each(verificationKinds)('%s keeps the code out of the subject and preview line', (kind) => {
    const mail = renderAuthMail({ kind, code: CODE, expiresInSeconds: 600 });

    expect(mail.subject).not.toContain(CODE);
    expect(preheaderOf(mail.html)).not.toContain(CODE);
    expect(preheaderOf(mail.html)).toContain('만료 시간: 10분');
  });

  it.each(authMailInputs)('$kind has no link, button, image, web font or remote style', (input) => {
    const mail = renderAuthMail(input);

    expect(linksOf(mail.html)).toEqual([]);
    expect(mail.html).not.toMatch(/<a[\s>]|href=|<img|<link|@import|@font-face|url\(/iu);
    expect(mail.text).not.toMatch(/https?:|www\./iu);
  });

  it.each([...authMailInputs, revisionNotice])(
    '$kind is light only and ends with the site label only',
    (input) => {
      const mail = renderAuthMail(input);

      expect(mail.html).toContain('<meta name="color-scheme" content="light">');
      expect(mail.html).toContain(':root{color-scheme:light;}');
      expect(mail.html).not.toMatch(/prefers-color-scheme|data-palette/u);
      expect(mail.html).toContain(`>${MAIL_SITE_LABEL}</p>`);
      expect(mail.html).not.toMatch(/공식 서비스|독립/u);
      expect(mail.text.endsWith(`--\n${MAIL_SITE_LABEL}`)).toBe(true);
    },
  );

  it('password changed notice carries no code block and asks for a report', () => {
    const mail = renderAuthMail({ kind: 'PASSWORD_CHANGED' });

    expect(mail.subject).toBe('[돔두리] 비밀번호가 변경되었어요');
    expect(mail.html).not.toContain('인증 코드');
    expect(mail.text).not.toContain('인증 코드');
    expect(mail.text).toContain('본인이 변경하지 않았다면 서비스의 문의하기를 통해 알려 주세요.');
  });

  it('revision notice has the confirmed words and exactly one link to the version page', () => {
    const mail = renderAuthMail(revisionNotice);

    expect(mail.subject).toBe('[돔두리] 개인정보 처리방침 변경 안내');
    expect(mail.html).toContain('>개인정보 처리방침이 바뀝니다</p>');
    expect(mail.html).toContain('>2026년 6월 22일부터 개인정보 처리방침이 바뀝니다.</p>');
    expect(linksOf(mail.html)).toEqual([
      'https://dormduri.com/legal/privacy/2026-06-22?status=scheduled&amp;ref=mail',
    ]);
    expect(mail.html).toContain('>새 개인정보 처리방침 보기</a>');
    expect(mail.html).not.toMatch(/<img|<link|@import|@font-face|url\(/iu);
    expect(mail.text).toContain(`새 개인정보 처리방침 보기: ${revisionNotice.versionUrl}`);
    expect(mail.text.match(/https?:/gu)).toHaveLength(1);
  });

  it('revision notice shows the change summary as published, split into items', () => {
    const mail = renderAuthMail(revisionNotice);

    expect(mail.html).toContain('>처리 위탁 항목을 정리했습니다.</p>');
    expect(mail.html).toContain('>발송 결과 알림 위탁을 더했다.</li>');
    expect(mail.html).toContain('>국외 이전 항목을 더했다.</li>');
    expect(mail.text).toContain(
      '처리 위탁 항목을 정리했습니다.\n주요 변경:\n- 발송 결과 알림 위탁을 더했다.\n- 국외 이전 항목을 더했다.',
    );
  });

  it('revision notice of a document without a public page keeps the words and drops the button', () => {
    const mail = renderAuthMail({
      ...revisionNotice,
      documentName: '개인정보 수집·이용 동의',
      versionUrl: null,
    });

    expect(mail.subject).toBe('[돔두리] 개인정보 수집·이용 동의 변경 안내');
    expect(mail.html).toContain('>개인정보 수집·이용 동의가 바뀝니다</p>');
    expect(mail.html).toContain('>2026년 6월 22일부터 개인정보 수집·이용 동의가 바뀝니다.</p>');
    expect(mail.html).toContain('>발송 결과 알림 위탁을 더했다.</li>');
    expect(linksOf(mail.html)).toEqual([]);
    expect(mail.html).not.toMatch(/<a[\s>]|href=|보기/u);
    expect(mail.text).not.toMatch(/https?:|보기/u);
    expect(mail.text.endsWith(`--\n${MAIL_SITE_LABEL}`)).toBe(true);
  });

  it('escapes document words and the address in the HTML', () => {
    const mail = renderAuthMail({
      ...revisionNotice,
      documentName: '약관 <b>"새"</b>',
      versionUrl: 'https://dormduri.com/legal/terms?x="><script>',
    });

    expect(mail.html).not.toMatch(/<b>|<script>/u);
    expect(mail.html).toContain('약관 &lt;b&gt;&quot;새&quot;&lt;/b&gt;');
    expect(linksOf(mail.html)).toEqual([
      'https://dormduri.com/legal/terms?x=&quot;&gt;&lt;script&gt;',
    ]);
  });
});

describe('auth mail words', () => {
  it.each([
    [600, '10분'],
    [900, '15분'],
    [60, '1분'],
    [90, '90초'],
    [30, '30초'],
    [0, '0초'],
  ])('formatExpiresIn(%i) reads %s', (seconds, expected) => {
    expect(formatExpiresIn(seconds)).toBe(expected);
  });

  it.each([
    ['2026-06-22', '2026년 6월 22일'],
    ['2026-12-01T00:00:00+09:00', '2026년 12월 1일'],
    ['2026', '2026'],
  ])('formatLegalNoticeDate(%s) reads %s', (value, expected) => {
    expect(formatLegalNoticeDate(value)).toBe(expected);
  });

  it.each([
    ['이용약관', '이'],
    ['개인정보 처리방침', '이'],
    ['개인정보 수집·이용 동의', '가'],
    ['만 14세 이상 확인', '이'],
    ['약관 ', '이'],
    ['Terms', '이'],
  ] as const)('subjectParticle(%s) reads %s', (name, particle) => {
    expect(subjectParticle(name)).toBe(particle);
  });

  it('keeps a summary without the marker as one lead paragraph', () => {
    expect(splitChangeSummary('  문구를 다듬었습니다.  ')).toEqual({
      lead: '문구를 다듬었습니다.',
      heading: null,
      items: [],
    });
  });

  it('splits after the marker on sentences ending in 다.', () => {
    expect(splitChangeSummary('주요 변경: 하나를 더했다. 둘을 뺐다.')).toEqual({
      lead: null,
      heading: '주요 변경',
      items: ['하나를 더했다.', '둘을 뺐다.'],
    });
  });
});
