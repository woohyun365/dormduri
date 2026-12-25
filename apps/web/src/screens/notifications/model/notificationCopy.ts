import type { RestoredNickname } from '@repo/notifications-contract';
import { loadCopy } from '../../ui/model/loadCopy';
import type { NotificationRow, NotificationRowKind } from './notificationRows';

// The notification inbox's words (/notifications). A notification says what happened in one line; what it is about (an
// inquiry's subject) is the line under it. The text of a report, an inquiry or a chat never shows here.
export const notificationCopy = {
  title: '알림',
  description: '문의 답변, 신고 처리, 새 대화 소식을 모아 둬요.',
  markAllRead: '모두 읽음으로 표시',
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
  emptyUnread: { title: '안 읽은 알림이 없어요', detail: '새 알림이 오면 여기에 먼저 보여요.' },
  /** Read out when a notification comes while the inbox is open. */
  arrived: (line: string) => `새 알림: ${line}`,
} as const;

export const notificationKindLines: Record<NotificationRowKind, string> = {
  SUPPORT_TICKET_CREATED: '문의가 접수됐어요',
  SUPPORT_TICKET_REPLIED: '문의에 답변이 왔어요',
  SUPPORT_TICKET_RESOLVED: '문의 처리가 끝났어요',
  SUPPORT_APPEAL_RESOLVED: '이의 신청 결과가 나왔어요',
  REPORT_RECEIVED: '신고가 접수됐어요',
  REPORT_RESOLVED: '신고 검토가 끝났어요',
  ENFORCEMENT_APPLIED: '운영 정책에 따른 조치를 확인해 주세요',
  ENFORCEMENT_LIFTED: '운영팀이 조치를 취소했어요',
  NICKNAME_ENFORCED: '운영 정책에 따라 닉네임을 바꿨어요',
  NICKNAME_RESTORED: '운영팀이 닉네임 변경을 취소했어요',
  PROFILE_FEEDBACK: '프로필을 한 번 확인해 주세요',
  CHAT_THREAD_CREATED: '새 대화가 시작됐어요',
  UNKNOWN: '새 소식이 있어요',
};

/** Under the line of a nickname change taken back: which nickname the member has now. */
export const restoredNicknameLines: Record<RestoredNickname, string> = {
  RESTORED: '원래 닉네임으로 되돌렸어요',
  KEPT_MEMBER_CHOICE: '그사이 닉네임이 바뀌어 지금 닉네임을 그대로 두었어요',
  KEPT_ORIGINAL_TAKEN: '원래 닉네임을 다른 회원이 쓰고 있어 지금 닉네임을 그대로 두었어요',
};

/** The last line of a row: who sent it and when. */
export function rowMeta({ sender, at }: Pick<NotificationRow, 'sender' | 'at'>): string {
  return sender ? `${sender} · ${at}` : at;
}
