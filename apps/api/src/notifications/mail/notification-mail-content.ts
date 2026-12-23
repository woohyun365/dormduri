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

// The mail copy of a support notification (docs/policies/support-communication.md SC-R5): what happened and the address of
// the ticket. Neither the answer nor the ticket's title or category goes in, also because a bounce notice repeats the
// subject line.

export type NotificationMailKind = Extract<
  NotificationKind,
  'SUPPORT_TICKET_REPLIED' | 'SUPPORT_TICKET_RESOLVED'
>;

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

export function isNotificationMailKind(kind: NotificationKind): kind is NotificationMailKind {
  return kind === 'SUPPORT_TICKET_REPLIED' || kind === 'SUPPORT_TICKET_RESOLVED';
}

/** The page of the ticket on the Web (/support/inquiries/[id]). It opens after a login. */
export function supportTicketUrl(ticketId: string): string {
  return `${MAIL_SITE_ORIGIN}/support/inquiries/${encodeURIComponent(ticketId)}`;
}

export function buildNotificationMailContent(input: {
  kind: NotificationMailKind;
  payload: unknown;
  ticketId: string;
}): MailContent {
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

export function renderNotificationMail(
  input: Parameters<typeof buildNotificationMailContent>[0],
): RenderedMail {
  const content = buildNotificationMailContent(input);
  return {
    subject: content.subject,
    html: renderMailCard(content, MAIL_THEME),
    text: renderMailText(content),
  };
}

function ticketMailWords(kind: NotificationMailKind, payload: unknown): TicketMailWords {
  const { status } = notificationPayloadSchemaByKind[kind].parse(payload);
  const closed = status === 'CLOSED';
  if (kind === 'SUPPORT_TICKET_RESOLVED') {
    return { ...DONE, closed };
  }
  return { ...(status === 'WAITING_USER' ? ANSWERED : ANSWERED_AND_DONE), closed };
}
