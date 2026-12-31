import type { NotificationKind, SentNotification } from '@repo/notifications-contract';

export const occurredAt = '2026-12-21T09:00:00.000Z';

const row = { readAt: null, createdAt: occurredAt };

// One notification the API may send for every kind: a kind without a sample does not type-check.
export const sentSamples = {
  SUPPORT_TICKET_CREATED: {
    ...row,
    id: 'notification-1',
    kind: 'SUPPORT_TICKET_CREATED',
    target: { type: 'SUPPORT_TICKET', id: 'ticket-1' },
    payload: { status: 'OPEN', category: 'ACCOUNT', occurredAt },
    sender: { type: 'SYSTEM', displayName: '돔두리' },
    subject: '로그인이 되지 않아요',
  },
  SUPPORT_TICKET_REPLIED: {
    ...row,
    id: 'notification-2',
    kind: 'SUPPORT_TICKET_REPLIED',
    target: { type: 'SUPPORT_TICKET', id: 'ticket-1' },
    payload: { status: 'WAITING_USER', occurredAt },
    sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
    subject: null,
  },
  SUPPORT_TICKET_RESOLVED: {
    ...row,
    id: 'notification-5',
    kind: 'SUPPORT_TICKET_RESOLVED',
    target: { type: 'SUPPORT_TICKET', id: 'ticket-1' },
    payload: { status: 'CLOSED', occurredAt },
    sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
    subject: '로그인이 되지 않아요',
  },
  SUPPORT_APPEAL_RESOLVED: {
    ...row,
    id: 'notification-11',
    kind: 'SUPPORT_APPEAL_RESOLVED',
    target: { type: 'SUPPORT_TICKET', id: 'ticket-2' },
    payload: { outcome: 'REVOKED', occurredAt },
    sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
    subject: '정지에 이의가 있어요',
  },
  REPORT_RECEIVED: {
    ...row,
    id: 'notification-3',
    kind: 'REPORT_RECEIVED',
    target: { type: 'REPORT', id: 'report-1' },
    payload: { status: 'RECEIVED', occurredAt },
    sender: { type: 'SYSTEM', displayName: '돔두리' },
    subject: null,
  },
  REPORT_RESOLVED: {
    ...row,
    id: 'notification-6',
    kind: 'REPORT_RESOLVED',
    target: { type: 'REPORT', id: 'report-1' },
    payload: { status: 'RESOLVED', outcome: 'NO_ACTION', occurredAt },
    sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
    subject: null,
  },
  ENFORCEMENT_APPLIED: {
    ...row,
    id: 'notification-7',
    kind: 'ENFORCEMENT_APPLIED',
    target: { type: 'ENFORCEMENT', id: 'sanction.sanction-1' },
    payload: { enforcement: 'WARNING', reason: 'FALSE_PROFILE', occurredAt },
    sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
    subject: null,
  },
  ENFORCEMENT_LIFTED: {
    ...row,
    id: 'notification-10',
    kind: 'ENFORCEMENT_LIFTED',
    target: { type: 'ENFORCEMENT', id: 'sanction.sanction-1' },
    payload: { enforcement: 'SUSPENSION', accountReopened: true, occurredAt },
    sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
    subject: null,
  },
  NICKNAME_ENFORCED: {
    ...row,
    id: 'notification-11',
    kind: 'NICKNAME_ENFORCED',
    target: { type: 'ENFORCEMENT', id: 'content-measure.measure-1' },
    payload: { reason: 'HATE_OR_DISCRIMINATION', occurredAt },
    sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
    subject: null,
  },
  NICKNAME_RESTORED: {
    ...row,
    id: 'notification-12',
    kind: 'NICKNAME_RESTORED',
    target: { type: 'ENFORCEMENT', id: 'content-measure.measure-1' },
    payload: { nickname: 'KEPT_MEMBER_CHOICE', occurredAt },
    sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
    subject: null,
  },
  PROFILE_FEEDBACK: {
    ...row,
    id: 'notification-8',
    kind: 'PROFILE_FEEDBACK',
    target: { type: 'ENFORCEMENT', id: 'sanction.sanction-2' },
    payload: { reason: 'FALSE_PROFILE', occurredAt },
    sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
    subject: null,
  },
  CHAT_THREAD_CREATED: {
    ...row,
    id: 'notification-4',
    kind: 'CHAT_THREAD_CREATED',
    target: { type: 'CHAT_THREAD', id: 'thread-1' },
    payload: { occurredAt },
    sender: { type: 'USER', displayName: '탈퇴한 사용자' },
    subject: null,
    readAt: '2026-12-21T09:05:00.000Z',
  },
} as const satisfies { [Kind in NotificationKind]: Extract<SentNotification, { kind: Kind }> };

export const sentList = Object.values(sentSamples);

/** The same notifications as lines of the inbox: only the line of a report names one. */
export const sentLines = sentList.map((notification) => ({
  ...notification,
  line: {
    count: 1,
    report:
      notification.target.type === 'REPORT'
        ? { targetType: 'PROFILE', targetNickname: '바쁜 수달', targetWithdrawn: false }
        : null,
  },
}));

// A notification of a kind added after this contract, with a payload this contract does not know.
export const newerNotification = {
  ...row,
  id: 'notification-9',
  kind: 'SEASON_SYSTEM_NOTICE',
  target: { type: 'ENFORCEMENT_NOTICE', id: 'notice-1' },
  payload: { effectiveAt: occurredAt },
  sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
  subject: null,
};

export const generalNotification = {
  id: 'notification-9',
  kind: 'UNKNOWN',
  readAt: null,
  createdAt: occurredAt,
};
