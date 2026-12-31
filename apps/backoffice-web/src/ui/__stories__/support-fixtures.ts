import type {
  BackofficeSupportTicketDetailResponse,
  BackofficeSupportTicketQueueResponse,
  SessionInfoResponse,
} from '@repo/shared/backoffice';
import { SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID } from '@repo/shared/support';
import type { ActiveSession } from '../../server/session';
import { activeOwner } from './fixtures';

// Inquiry story fixtures (design guide ⑨): made-up inquiries, members and operators only (public repository). Every wait and
// deadline is as of one drawing time, so a story reads the same on any day.

type QueueTicket = BackofficeSupportTicketQueueResponse['items'][number];
type TicketDetail = BackofficeSupportTicketDetailResponse;

export const TICKETS_DRAWN_AT = '2026-12-01T01:00:00.000Z';
export const TICKET_CURSOR = 'story-ticket-cursor';

/** A support operator: the inquiry permissions the screens ask for and no other. */
export const activeSupportOperator: ActiveSession = {
  ...activeOwner,
  session: {
    ...activeOwner.session,
    account: {
      id: '7f9c83e5-0000-4000-8000-000000000007',
      email: 'support@example.test',
      displayName: '문의 담당',
    },
    roles: ['SUPPORT_OPERATOR'],
    permissions: ['admin:operations:read', 'admin:support:read', 'admin:support:reply'],
  } satisfies SessionInfoResponse,
};

const row = (
  head: string,
  ticket: Partial<QueueTicket> & Pick<QueueTicket, 'category' | 'status' | 'lastMessageAt'>,
): QueueTicket => ({
  id: `${head}-0000-4000-8000-00000000c001`,
  createdAt: ticket.lastMessageAt,
  appealCategory: null,
  privacyRequestDueAt: null,
  ...ticket,
});

/** What waits for an operator, the longest wait first: over a day, an appeal, a privacy request and one just in. */
export const waitingTickets: QueueTicket[] = [
  row('5a1b7c20', {
    category: 'MATCHING',
    status: 'OPEN',
    lastMessageAt: '2026-11-29T21:30:00.000Z',
  }),
  row('6b2c8d31', {
    category: 'APPEAL',
    appealCategory: 'REPORT_RESULT',
    status: 'WAITING_OPERATOR',
    createdAt: '2026-11-27T04:10:00.000Z',
    lastMessageAt: '2026-11-30T12:05:00.000Z',
  }),
  row('7c3d9e42', {
    category: 'PRIVACY_REQUEST',
    status: 'OPEN',
    lastMessageAt: '2026-11-30T23:40:00.000Z',
    privacyRequestDueAt: '2026-12-11T14:59:59.999Z',
  }),
  row('8d4eaf53', {
    category: 'BUG',
    status: 'OPEN',
    lastMessageAt: '2026-12-01T00:59:30.000Z',
  }),
];

/** Every open privacy request, the nearest deadline first: one past its deadline and one waiting for the member. */
export const privacyTickets: QueueTicket[] = [
  row('9e5fb064', {
    category: 'PRIVACY_REQUEST',
    status: 'WAITING_OPERATOR',
    createdAt: '2026-11-19T02:00:00.000Z',
    lastMessageAt: '2026-11-28T02:00:00.000Z',
    privacyRequestDueAt: '2026-11-29T14:59:59.999Z',
  }),
  row('af60c175', {
    category: 'PRIVACY_REQUEST',
    status: 'WAITING_USER',
    createdAt: '2026-11-24T02:00:00.000Z',
    lastMessageAt: '2026-11-25T05:00:00.000Z',
    privacyRequestDueAt: '2026-12-04T14:59:59.999Z',
  }),
];

export const resolvedTickets: QueueTicket[] = [
  row('b071d286', {
    category: 'ACCOUNT',
    status: 'RESOLVED',
    createdAt: '2026-11-28T03:00:00.000Z',
    lastMessageAt: '2026-11-28T07:20:00.000Z',
  }),
];

export const manyTickets: QueueTicket[] = Array.from({ length: 50 }, (_, index) => ({
  ...waitingTickets[index % waitingTickets.length]!,
  id: `${(0xc1000000 + index * 0x10001).toString(16)}-0000-4000-8000-00000000c002`,
}));

const MEMBER = 'e2a3f498-0000-4000-8000-00000000d001';

export const ticketOpen: TicketDetail = {
  ticket: {
    ...waitingTickets[0]!,
    subject: '매칭 결과가 보이지 않아요',
    requesterUserId: MEMBER,
    relatedEntityId: null,
    closedAt: null,
    statusChangedAt: '2026-11-29T21:30:00.000Z',
  },
  messages: [
    {
      id: '0e1f2a30-0000-4000-8000-00000000e001',
      senderType: 'USER',
      operatorDisplayName: null,
      body: '어제 밤에 매칭이 끝났다는 알림을 받았는데 결과 화면이 비어 있습니다.\n\n앱을 다시 열어도 같습니다. 확인해 주세요.',
      createdAt: '2026-11-29T21:30:00.000Z',
    },
  ],
};

/** An appeal in its second round: an operator asked, the member answered. */
export const ticketAppeal: TicketDetail = {
  ticket: {
    ...waitingTickets[1]!,
    subject: '신고 처리 결과를 다시 봐 주세요',
    requesterUserId: MEMBER,
    relatedEntityId: 'f3b4a5a9-0000-4000-8000-00000000f001',
    closedAt: null,
    statusChangedAt: '2026-11-30T12:05:00.000Z',
  },
  messages: [
    {
      id: '0e1f2a30-0000-4000-8000-00000000e011',
      senderType: 'USER',
      operatorDisplayName: null,
      body: '제가 신고한 건이 조치 없음으로 끝났습니다. 대화 내용을 다시 확인해 주세요.',
      createdAt: '2026-11-27T04:10:00.000Z',
    },
    {
      id: '0e1f2a30-0000-4000-8000-00000000e012',
      senderType: 'OPERATOR',
      operatorDisplayName: '시험 운영자',
      body: '확인하려면 문제가 된 대화의 날짜가 필요합니다. 기억나는 날짜를 알려 주세요.',
      createdAt: '2026-11-28T01:15:00.000Z',
    },
    {
      id: '0e1f2a30-0000-4000-8000-00000000e013',
      senderType: 'USER',
      operatorDisplayName: null,
      body: '11월 25일 저녁입니다.',
      createdAt: '2026-11-30T12:05:00.000Z',
    },
  ],
};

export const ticketPrivacy: TicketDetail = {
  ticket: {
    ...privacyTickets[0]!,
    subject: '내 정보를 지워 주세요',
    requesterUserId: MEMBER,
    relatedEntityId: null,
    closedAt: null,
    statusChangedAt: '2026-11-28T02:00:00.000Z',
  },
  messages: [
    {
      id: '0e1f2a30-0000-4000-8000-00000000e021',
      senderType: 'USER',
      operatorDisplayName: null,
      body: '예전에 올린 프로필 사진이 남아 있는지 확인하고 지워 주세요.',
      createdAt: '2026-11-19T02:00:00.000Z',
    },
  ],
};

/** The withdrawal a restricted member asks for signed in (support-communication.md SC-R4). */
export const ticketWithdrawal: TicketDetail = {
  ticket: {
    ...ticketPrivacy.ticket,
    subject: '탈퇴 요청',
    relatedEntityId: SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
  },
  messages: [
    {
      ...ticketPrivacy.messages[0]!,
      body: '계정 탈퇴를 요청합니다. 탈퇴 전 안내를 모두 확인했습니다.',
    },
  ],
};

export const ticketResolved: TicketDetail = {
  ticket: {
    ...ticketAppeal.ticket,
    status: 'RESOLVED',
    lastMessageAt: '2026-11-30T14:00:00.000Z',
    closedAt: '2026-11-30T14:00:00.000Z',
    statusChangedAt: '2026-11-30T14:00:00.000Z',
  },
  messages: [
    ...ticketAppeal.messages,
    {
      id: '0e1f2a30-0000-4000-8000-00000000e014',
      senderType: 'OPERATOR',
      // The audit row that named the operator is erased before a kept inquiry is.
      operatorDisplayName: null,
      body: '말씀하신 날짜의 대화를 다시 확인했고 결과를 신고 화면에 적었습니다.',
      createdAt: '2026-11-30T14:00:00.000Z',
    },
  ],
};

export const ticketClosed: TicketDetail = {
  ...ticketResolved,
  ticket: {
    ...ticketResolved.ticket,
    status: 'CLOSED',
    statusChangedAt: '2026-12-01T00:30:00.000Z',
  },
};

/** A subject from before the limit became 50, a long text and operator name, without a space to break at. */
export const ticketLong: TicketDetail = {
  ticket: { ...ticketOpen.ticket, subject: '공백없이이어지는아주긴문의제목'.repeat(8) },
  messages: [
    {
      ...ticketOpen.messages[0]!,
      body: '공백없이이어지는아주긴문의내용입니다그대로끝까지보여야합니다'.repeat(40),
    },
    {
      id: '0e1f2a30-0000-4000-8000-00000000e031',
      senderType: 'OPERATOR',
      operatorDisplayName: '이름이아주긴운영자'.repeat(8),
      body: '확인하고 있습니다.',
      createdAt: '2026-11-29T22:00:00.000Z',
    },
  ],
};
