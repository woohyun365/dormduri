import type { NotificationRow } from '../model/notificationRows';

const inquiry = '/support/inquiries/t-104';
export const rows: NotificationRow[] = [
  {
    id: 'n1',
    kind: 'SUPPORT_TICKET_REPLIED',
    subject: '시즌 신청서를 다시 고칠 수 있나요?',
    count: 3,
    sender: '돔두리 운영팀',
    at: '12분 전',
    day: 'today',
    unread: true,
    path: inquiry,
  },
  {
    id: 'n2',
    kind: 'CHAT_THREAD_CREATED',
    sender: '조용한너구리',
    fromMember: true,
    at: '1시간 전',
    day: 'today',
    unread: true,
  },
  {
    id: 'n3',
    kind: 'REPORT_RECEIVED',
    subject: '프로필 · 바쁜수달님 신고',
    sender: '돔두리',
    at: '12월 23일',
    day: 'yesterday',
    unread: true,
  },
  {
    id: 'n4',
    kind: 'SUPPORT_TICKET_CREATED',
    subject:
      '기숙사 배정 결과가 나온 뒤에도 룸메이트를 바꿀 수 있는지, 바꾸려면 언제까지 문의하나요',
    sender: '돔두리',
    at: '12월 21일',
    day: 'week',
    unread: false,
    path: '/support/inquiries/t-90',
  },
  { id: 'n5', kind: 'UNKNOWN', at: '12월 14일', day: 'earlier', unread: false },
  {
    id: 'n6',
    kind: 'REPORT_RECEIVED',
    sender: '돔두리',
    at: '12월 2일',
    day: 'earlier',
    unread: false,
  },
];

/** An inquiry's subject at its longest (50 characters). */
export const longTitleRow: NotificationRow = {
  id: 'long',
  kind: 'SUPPORT_TICKET_REPLIED',
  subject:
    '기숙사배정결과가나온뒤에도룸메이트를바꿀수있는지바꾸려면언제까지문의해야하는지알려주세요부탁드립니다',
  sender: '돔두리 운영팀',
  at: '방금',
  day: 'today',
  unread: true,
  path: '/support/inquiries/t-91',
};
