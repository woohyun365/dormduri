// The content of the auth mails, shared by the code card HTML and the text part. The
// verification mails and the password change notice carry no link; the revision notice carries the
// one link to the new version when the document has a public page, and no link otherwise. The
// preview line never carries the code (lock screen notifications show it). The footer names the site
// only (the independent-service notice belongs to the screens).

export type AuthMailInput =
  | {
      kind:
        | 'SIGNUP_VERIFICATION'
        | 'PASSWORD_RESET_VERIFICATION'
        | 'PASSWORD_CHANGE_VERIFICATION'
        | 'RECOVERY_EMAIL_VERIFICATION'
        | 'FIND_EMAIL_VERIFICATION';
      code: string;
      expiresInSeconds: number;
    }
  | { kind: 'PASSWORD_CHANGED' }
  | {
      kind: 'LEGAL_REVISION_NOTICE';
      documentName: string;
      /** The new version's effective date, YYYY-MM-DD (KST). */
      appliesFrom: string;
      /** The change summary as published (LB-R10); split for display only, never reworded. */
      changeSummary: string;
      /** The new version's public address, or null for a document without a public page. */
      versionUrl: string | null;
    };

export type AuthMailCode = { label: string; value: string; expiry: string };

export type AuthMailAction = { label: string; url: string };

export type AuthMailSummary = { lead: string | null; heading: string | null; items: string[] };

export type AuthMailContent = {
  subject: string;
  /** Inbox preview line. It never carries the code. */
  preheader: string;
  title: string;
  lead: string[];
  code: AuthMailCode | null;
  summary: AuthMailSummary | null;
  action: AuthMailAction | null;
  safety: string[];
  footer: string[];
};

export const AUTH_MAIL_SERVICE_NAME = '돔두리';
export const AUTH_MAIL_SITE_LABEL = 'dormduri.com';

const NOT_REQUESTED = '본인이 요청하지 않았다면 이 메일을 무시해 주세요.';
// The change code is asked for from a signed-in session, so a request nobody made means someone else is signed in
// (docs/policies/authentication.md AU-R157).
const CHANGE_NOT_REQUESTED =
  '본인이 요청하지 않았다면 다른 사람이 계정에 로그인했을 수 있어요. 로그인한 기기를 확인하고 비밀번호를 바꿔 주세요.';

// A recovery code goes to an address the member typed, so the mail says the address stays unregistered without the
// code (docs/policies/authentication.md AU-R159).
const RECOVERY_NOT_REQUESTED = `${NOT_REQUESTED} 코드를 입력하지 않으면 이 주소는 등록되지 않아요.`;

const VERIFICATION_MAIL_WORDS = {
  SIGNUP_VERIFICATION: {
    subject: '[돔두리] 이메일 인증 코드',
    title: '이메일 인증 코드',
    lead: '돔두리 이메일 인증 코드입니다.',
    safety: NOT_REQUESTED,
  },
  PASSWORD_RESET_VERIFICATION: {
    subject: '[돔두리] 비밀번호 재설정 인증 코드',
    title: '비밀번호 재설정 인증 코드',
    lead: '돔두리 비밀번호 재설정 인증 코드입니다.',
    safety: NOT_REQUESTED,
  },
  PASSWORD_CHANGE_VERIFICATION: {
    subject: '[돔두리] 비밀번호 변경 인증 코드',
    title: '비밀번호 변경 인증 코드',
    lead: '돔두리 비밀번호 변경 인증 코드입니다.',
    safety: CHANGE_NOT_REQUESTED,
  },
  RECOVERY_EMAIL_VERIFICATION: {
    subject: '[돔두리] 복구 이메일 인증 코드',
    title: '복구 이메일 인증 코드',
    lead: '돔두리 복구 이메일 인증 코드입니다.',
    safety: RECOVERY_NOT_REQUESTED,
  },
  FIND_EMAIL_VERIFICATION: {
    subject: '[돔두리] 이메일 찾기 인증 코드',
    title: '이메일 찾기 인증 코드',
    lead: '돔두리 이메일 찾기 인증 코드입니다.',
    safety: NOT_REQUESTED,
  },
} as const;
const SUMMARY_MARKER = '주요 변경:';
const footer = [AUTH_MAIL_SITE_LABEL];

// Whole minutes as 분, otherwise 초.
export function formatExpiresIn(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (seconds > 0 && seconds % 60 === 0 && minutes > 0) return `${minutes}분`;
  return `${seconds}초`;
}

// The same words as the Web Legal screens and the Landing revision line: '2026-06-22' reads
// '2026년 6월 22일'.
export function formatLegalNoticeDate(value: string): string {
  const [year, month, day] = value.slice(0, 10).split('-');
  if (!year || !month || !day) return value.slice(0, 10);
  return `${year}년 ${Number(month)}월 ${Number(day)}일`;
}

// The subject particle after a document name: 이 after a final consonant, 가 after a vowel
// ('개인정보 처리방침이', '개인정보 수집·이용 동의가'). A name that does not end in a Hangul syllable
// keeps 이.
export function subjectParticle(name: string): '이' | '가' {
  const last = name.trimEnd().codePointAt(name.trimEnd().length - 1) ?? 0;
  if (last < 0xac00 || last > 0xd7a3) return '이';
  return (last - 0xac00) % 28 === 0 ? '가' : '이';
}

// The Legal screen splits a change summary the same way (text before the marker, then one item per
// sentence ending in 다.); the words are not changed.
export function splitChangeSummary(text: string): AuthMailSummary {
  const markerAt = text.indexOf(SUMMARY_MARKER);
  if (markerAt < 0) return { lead: text.trim() || null, heading: null, items: [] };
  const lead = text.slice(0, markerAt).trim();
  const rest = text.slice(markerAt + SUMMARY_MARKER.length).trim();
  const items = rest
    .split(/(?<=다\.)\s+/u)
    .map((item) => item.trim())
    .filter(Boolean);
  return { lead: lead || null, heading: '주요 변경', items };
}

export function buildAuthMailContent(input: AuthMailInput): AuthMailContent {
  switch (input.kind) {
    case 'SIGNUP_VERIFICATION':
    case 'PASSWORD_RESET_VERIFICATION':
    case 'PASSWORD_CHANGE_VERIFICATION':
    case 'RECOVERY_EMAIL_VERIFICATION':
    case 'FIND_EMAIL_VERIFICATION': {
      const words = VERIFICATION_MAIL_WORDS[input.kind];
      const expiry = `만료 시간: ${formatExpiresIn(input.expiresInSeconds)}`;
      return {
        subject: words.subject,
        preheader: `${words.lead} ${expiry}`,
        title: words.title,
        lead: [words.lead],
        code: { label: '인증 코드', value: input.code, expiry },
        summary: null,
        action: null,
        safety: [words.safety],
        footer,
      };
    }
    case 'PASSWORD_CHANGED':
      return {
        subject: '[돔두리] 비밀번호가 변경되었어요',
        preheader: '돔두리 계정의 비밀번호가 변경되었어요.',
        title: '비밀번호가 변경되었어요',
        lead: ['돔두리 계정의 비밀번호가 변경되었어요.'],
        code: null,
        summary: null,
        action: null,
        safety: ['본인이 변경하지 않았다면 서비스의 문의하기를 통해 알려 주세요.'],
        footer,
      };
    case 'LEGAL_REVISION_NOTICE': {
      const changes = `${input.documentName}${subjectParticle(input.documentName)} 바뀝니다`;
      const line = `${formatLegalNoticeDate(input.appliesFrom)}부터 ${changes}.`;
      return {
        subject: `[돔두리] ${input.documentName} 변경 안내`,
        preheader: line,
        title: changes,
        lead: [line],
        code: null,
        summary: splitChangeSummary(input.changeSummary),
        action:
          input.versionUrl === null
            ? null
            : { label: `새 ${input.documentName} 보기`, url: input.versionUrl },
        safety: [],
        footer,
      };
    }
  }
}

// The text part sent with the HTML: the same blocks in order, the revision notice's link when it
// has one, and the footer.
export function renderAuthMailText(content: AuthMailContent): string {
  const blocks: string[][] = [content.lead];
  if (content.code)
    blocks.push([`${content.code.label}: ${content.code.value}`, content.code.expiry]);
  if (content.summary) {
    const summary: string[] = [];
    if (content.summary.lead) summary.push(content.summary.lead);
    if (content.summary.heading) summary.push(`${content.summary.heading}:`);
    summary.push(...content.summary.items.map((item) => `- ${item}`));
    blocks.push(summary);
  }
  if (content.action) blocks.push([`${content.action.label}: ${content.action.url}`]);
  if (content.safety.length > 0) blocks.push(content.safety);
  blocks.push(['--', ...content.footer]);
  return blocks.map((block) => block.join('\n')).join('\n\n');
}
