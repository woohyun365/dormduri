import {
  notificationPayloadSchemaByKind,
  type NotificationKind,
} from '@repo/notifications-contract';
import { renderMailCard } from '../../platform/mail/mail-card.js';
import {
  MAIL_SITE_LABEL,
  MAIL_SITE_ORIGIN,
  renderMailText,
  type MailContent,
} from '../../platform/mail/mail-content.js';
import { MAIL_THEME } from '../../platform/mail/mail-theme.js';
import type { RenderedMail } from '../../platform/mail/ses-mail-transport.js';
import type { NotificationEnforcementMailMeasure } from '../application/ports/notification-enforcement-mail.port.js';

// The mail copy of a notification: what happened and where to read on, also because a bounce notice repeats the subject
// line. For a ticket (docs/policies/support-communication.md SC-R5) neither the answer nor its title or category goes in.
// A suspension or a permanent ban says which it is and until when, and leads to the login that shows the rest; the reason,
// the report and the measure's id do not go in, nor anything of the measure when the account opens again
// (docs/policies/notification-inbox.md NI-R17).

type TicketMailKind = Extract<
  NotificationKind,
  'SUPPORT_TICKET_REPLIED' | 'SUPPORT_TICKET_RESOLVED'
>;
export type NotificationMailKind = TicketMailKind | 'ENFORCEMENT_APPLIED' | 'ENFORCEMENT_LIFTED';

type TicketMailWords = Pick<MailContent, 'subject' | 'title'> & { line: string; closed: boolean };

const OPEN_TICKET_LABEL = '문의 확인하기';
const TEXT_STAYS_IN_APP = '개인정보를 지키려고 문의와 답변 내용은 메일에 담지 않아요.';
const WHY_SENT = "'답변을 메일로도 받기'를 켠 문의라서 보냈어요.";
/** A closed ticket shows no switch, and no mail follows it. */
const TURN_OFF_HINT = '문의 화면에서 언제든 끌 수 있어요.';

const ANSWERED = {
  subject: '[돔두리] 문의에 답변이 왔어요',
  title: '문의에 답변이 왔어요',
  line: '남겨 주신 문의에 운영팀이 답변했어요.',
};
const ANSWERED_AND_DONE = {
  ...ANSWERED,
  line: '남겨 주신 문의에 운영팀이 답변하고 처리를 마쳤어요.',
};
const DONE = {
  subject: '[돔두리] 문의 처리가 끝났어요',
  title: '문의 처리가 끝났어요',
  line: '남겨 주신 문의를 운영팀이 확인하고 처리를 마쳤어요.',
};

const SUSPENDED_LINE = '운영 정책에 따라 계정 이용이 정지됐어요.';
const BANNED_LINE = '운영 정책에 따라 계정이 영구 이용 정지됐어요.';
const REOPENED_LINE = '계정 이용 제한이 해제되어 서비스를 다시 이용할 수 있어요.';

// The end of a suspension in Korean time with its year ('2027년 1월 15일 오후 3:00').
const seoulMinute = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/**
 * The login, which goes on to the restriction's page (/restricted). The mail names the login and not that page, since the
 * login also opens while an earlier Web that has no such page serves.
 */
const RESTRICTION_URL = `${MAIL_SITE_ORIGIN}/login?next=%2Frestricted`;

function restrictedMail(measure: NotificationEnforcementMailMeasure): MailContent {
  const banned = measure.kind === 'PERMANENT_BAN';
  const line = banned ? BANNED_LINE : SUSPENDED_LINE;
  const title = banned ? '계정이 영구 이용 정지됐어요' : '계정 이용이 정지됐어요';
  return {
    subject: `[돔두리] ${title}`,
    preheader: line,
    title,
    lead: [line, lastingLine(measure)],
    code: null,
    summary: null,
    action: { label: '로그인하고 이유 보기', url: RESTRICTION_URL },
    safety: [
      '로그인하면 이유를 보고 이의를 신청할 수 있어요.',
      '로그인할 수 없으면 고객센터(dormduri.com/support)에 적힌 이메일로 알려 주세요.',
    ],
    footer: [MAIL_SITE_LABEL],
  };
}

function lastingLine(measure: NotificationEnforcementMailMeasure): string {
  if (measure.kind === 'PERMANENT_BAN') {
    return '이 계정으로는 서비스를 더 이상 이용할 수 없어요.';
  }
  return measure.until
    ? `${seoulMinute.format(measure.until)}까지 이용이 정지돼요.`
    : '정지 해제 시점은 운영팀 검토 후 안내해 드려요.';
}

const REOPENED_MAIL: MailContent = {
  subject: '[돔두리] 계정을 다시 이용할 수 있어요',
  preheader: REOPENED_LINE,
  title: '계정을 다시 이용할 수 있어요',
  lead: [REOPENED_LINE],
  code: null,
  summary: null,
  action: { label: '돔두리 열기', url: MAIL_SITE_ORIGIN },
  safety: [],
  footer: [MAIL_SITE_LABEL],
};

export function isNotificationMailKind(kind: NotificationKind): kind is NotificationMailKind {
  return (
    kind === 'SUPPORT_TICKET_REPLIED' ||
    kind === 'SUPPORT_TICKET_RESOLVED' ||
    kind === 'ENFORCEMENT_APPLIED' ||
    kind === 'ENFORCEMENT_LIFTED'
  );
}

/** The page of the ticket on the Web (/support/inquiries/[id]). It opens after a login. */
export function supportTicketUrl(ticketId: string): string {
  return `${MAIL_SITE_ORIGIN}/support/inquiries/${encodeURIComponent(ticketId)}`;
}

export type NotificationMailInput =
  | { kind: TicketMailKind; payload: unknown; ticketId: string }
  | { kind: 'ENFORCEMENT_APPLIED'; measure: NotificationEnforcementMailMeasure }
  | { kind: 'ENFORCEMENT_LIFTED' };

export function buildNotificationMailContent(input: NotificationMailInput): MailContent {
  if (input.kind === 'ENFORCEMENT_APPLIED') return restrictedMail(input.measure);
  if (input.kind === 'ENFORCEMENT_LIFTED') return REOPENED_MAIL;
  const words = ticketMailWords(input.kind, input.payload);
  return {
    subject: words.subject,
    preheader: words.line,
    title: words.title,
    lead: [words.line],
    code: null,
    summary: null,
    action: { label: OPEN_TICKET_LABEL, url: supportTicketUrl(input.ticketId) },
    safety: [TEXT_STAYS_IN_APP, words.closed ? WHY_SENT : `${WHY_SENT} ${TURN_OFF_HINT}`],
    footer: [MAIL_SITE_LABEL],
  };
}

export function renderNotificationMail(input: NotificationMailInput): RenderedMail {
  const content = buildNotificationMailContent(input);
  return {
    subject: content.subject,
    html: renderMailCard(content, MAIL_THEME),
    text: renderMailText(content),
  };
}

function ticketMailWords(kind: TicketMailKind, payload: unknown): TicketMailWords {
  const { status } = notificationPayloadSchemaByKind[kind].parse(payload);
  const closed = status === 'CLOSED';
  if (kind === 'SUPPORT_TICKET_RESOLVED') {
    return { ...DONE, closed };
  }
  return { ...(status === 'WAITING_USER' ? ANSWERED : ANSWERED_AND_DONE), closed };
}
