import type { RestoredNickname } from '@repo/notifications-contract';
import { loadCopy } from '../../ui/model/loadCopy';
import type { NotificationRow, NotificationRowKind } from './notificationRows';

// The words of the notification inbox (/notifications) and of the window under the bell. A notification is one sentence
// that starts with the name of what it is about (Owner 2026-12-28). The text of a report, an inquiry or a chat never shows
// here.
export const notificationCopy = {
  title: '알림',
  markAllRead: '모두 읽음',
  marking: '표시하는 중',
  marked: '모두 읽음으로 표시했어요.',
  markFailed: {
    title: '모두 읽음으로 표시하지 못했어요',
    detail: '네트워크를 확인한 뒤 다시 시도해 주세요.',
  },
  /** What pressing a row that opens no page does. */
  markRead: '읽음으로 표시',
  /** Under a row whose mark did not reach the service. */
  readFailed: {
    title: '읽음으로 표시하지 못했어요',
    detail: '네트워크를 확인한 뒤 다시 시도해 주세요.',
  },
  load: loadCopy('알림을'),
  /** The rows in the window under the bell. */
  newest: '최근 알림',
  tabsName: '알림 보기',
  all: '전체',
  unread: '안 읽음',
  days: { today: '오늘', yesterday: '어제', week: '이번 주', earlier: '이전' },
  more: '더 보기',
  loadingMore: '불러오는 중',
  moreFailed: {
    title: '이전 알림을 불러오지 못했어요',
    detail: '네트워크를 확인한 뒤 다시 시도해 주세요.',
  },
  empty: {
    title: '아직 받은 알림이 없어요',
    detail: '문의에 답변이 오거나 새 대화가 시작되면 여기에 알려 드려요.',
  },
  emptyUnread: { title: '안 읽은 알림이 없어요' },
  /** Read out when a notification comes while the inbox is open. */
  arrived: (line: string) => `새 알림: ${line}`,
} as const;

/**
 * Each kind's sentence: the name it starts with, and the rest as it follows that name. An inquiry's subject, a report's
 * title and the other member of a chat take the name's place when they are known (notificationSentence).
 */
const kindSentences: Record<NotificationRowKind, NotificationSentence> = {
  SUPPORT_TICKET_CREATED: { name: '문의', rest: '가 접수됐어요.' },
  SUPPORT_TICKET_REPLIED: { name: '문의', rest: '에 답변이 왔어요.' },
  SUPPORT_TICKET_RESOLVED: { name: '문의', rest: ' 처리가 끝났어요.' },
  SUPPORT_APPEAL_RESOLVED: { name: '이의 신청', rest: ' 결과가 나왔어요.' },
  REPORT_RECEIVED: { name: '신고', rest: '가 접수됐어요.' },
  REPORT_RESOLVED: { name: '신고', rest: ' 검토가 끝났어요.' },
  ENFORCEMENT_APPLIED: { name: '운영 정책에 따른 조치', rest: '를 확인해 주세요.' },
  ENFORCEMENT_LIFTED: { name: '운영 정책에 따른 조치', rest: '가 취소됐어요.' },
  NICKNAME_ENFORCED: { name: '닉네임', rest: '이 운영 정책에 따라 바뀌었어요.' },
  NICKNAME_RESTORED: { name: '닉네임 변경', rest: '이 취소됐어요.' },
  PROFILE_FEEDBACK: { name: '프로필', rest: '을 한 번 확인해 주세요.' },
  CHAT_THREAD_CREATED: { name: '', rest: '새 대화가 시작됐어요.' },
  UNKNOWN: { name: '', rest: '새 소식이 있어요.' },
};

/** After a nickname change was taken back: which nickname the member has now. */
const restoredNicknames: Record<RestoredNickname, string> = {
  RESTORED: '이 취소돼 원래 닉네임으로 돌아왔어요.',
  KEPT_MEMBER_CHOICE: '이 취소됐어요. 그사이 새로 바꾼 닉네임은 그대로예요.',
  KEPT_ORIGINAL_TAKEN:
    '이 취소됐어요. 원래 닉네임은 다른 회원이 쓰고 있어 지금 닉네임을 그대로 두었어요.',
};

/** One notification in words: the name it is about, drawn bold, and what happened. */
export type NotificationSentence = { readonly name: string; readonly rest: string };

export function notificationSentence({
  kind,
  subject,
  sender,
  count = 1,
  nickname,
}: Pick<
  NotificationRow,
  'kind' | 'subject' | 'sender' | 'count' | 'nickname'
>): NotificationSentence {
  const { name, rest } = kindSentences[kind];
  switch (kind) {
    case 'SUPPORT_TICKET_CREATED':
    case 'SUPPORT_TICKET_REPLIED':
    case 'SUPPORT_TICKET_RESOLVED':
    case 'SUPPORT_APPEAL_RESOLVED': {
      const said =
        kind === 'SUPPORT_TICKET_REPLIED' && count > 1 ? `에 답변이 ${count}개 왔어요.` : rest;
      return subject ? { name: subject, rest: ` ${name}${said}` } : { name, rest: said };
    }
    case 'REPORT_RECEIVED':
    case 'REPORT_RESOLVED':
      return { name: subject ?? name, rest };
    case 'CHAT_THREAD_CREATED':
      return sender ? { name: sender, rest: `님과 ${rest}` } : { name, rest };
    case 'NICKNAME_RESTORED':
      return { name, rest: nickname ? restoredNicknames[nickname] : rest };
    default:
      return { name, rest };
  }
}

/** Each kind's sentence without the name of one inquiry, report or member. */
export const notificationKindLines = Object.fromEntries(
  Object.entries(kindSentences).map(([kind, { name, rest }]) => [kind, `${name}${rest}`]),
) as Record<NotificationRowKind, string>;
