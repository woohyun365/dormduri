import type {
  BackofficeAppealDecisionResponse,
  BackofficeAppealDetailResponse,
  BackofficeAppealQueueResponse,
  BackofficeSupportTicketDetailResponse,
  MemberMeasure,
  NicknameRestoreOutcome,
  SessionInfoResponse,
} from '@repo/shared/backoffice';
import type { ActiveSession } from '../../server/session';
import {
  activeReportOperator,
  memberMeasures,
  nicknameMeasures,
  nicknameRestored,
  openEnded,
  RENDERED_AT,
} from './report-fixtures';
import { MEMBER_ID } from './user-fixtures';

// Appeal story fixtures (design guide ⑨): made-up members, texts and ids only (public repository). Every deadline is as of
// one drawing time, the one of the report fixtures.

/** The case handling role with the appeal permission its screens ask for. */
export const activeAppealOperator: ActiveSession = {
  ...activeReportOperator,
  session: {
    ...activeReportOperator.session,
    permissions: [...activeReportOperator.session.permissions, 'admin:appeal:decide'],
  } satisfies SessionInfoResponse,
};

export const APPEAL_CURSOR = 'story-appeal-cursor';

type QueueAppeal = BackofficeAppealQueueResponse['items'][number];
type AppealDetail = BackofficeAppealDetailResponse;
type Message = AppealDetail['messages'][number];

const id = (head: string, tail: string) => `${head}-0000-4000-8000-00000000${tail}`;
const row = (
  head: string,
  fields: Omit<QueueAppeal, 'id' | 'dueAt' | 'lastMessageAt'> & Partial<QueueAppeal>,
): QueueAppeal => ({
  id: id(head, 'f501'),
  lastMessageAt: fields.createdAt,
  dueAt: new Date(Date.parse(fields.createdAt) + 7 * 86_400_000).toISOString(),
  ...fields,
});

/** The nearest deadline first: one past it, one while the member is asked, and one of each other kind. */
export const openAppeals: readonly QueueAppeal[] = [
  row('a1f04c72', {
    appealCategory: 'SANCTION',
    status: 'WAITING_OPERATOR',
    createdAt: '2026-12-15T09:20:00.000Z',
    lastMessageAt: '2026-12-18T02:11:00.000Z',
  }),
  row('b7730e19', {
    appealCategory: 'TEMPORARY_RESTRICTION',
    status: 'WAITING_USER',
    createdAt: '2026-12-19T05:02:00.000Z',
    lastMessageAt: '2026-12-20T01:40:00.000Z',
  }),
  row('c90d5b3e', {
    appealCategory: 'REPORT_RESULT',
    status: 'OPEN',
    createdAt: '2026-12-21T12:30:00.000Z',
  }),
  row('d2486fa0', {
    appealCategory: 'SANCTION',
    status: 'OPEN',
    createdAt: '2026-12-22T22:45:00.000Z',
  }),
];

export const manyAppeals: readonly QueueAppeal[] = Array.from({ length: 50 }, (_, index) => ({
  ...openAppeals[index % openAppeals.length]!,
  id: id((0xe1000000 + index * 0x10001).toString(16), 'f502'),
}));

const message = (tail: string, body: string, createdAt: string, operator?: string): Message => ({
  id: id('0e1f2a30', tail),
  senderType: operator ? 'OPERATOR' : 'USER',
  operatorDisplayName: operator ?? null,
  body,
  createdAt,
});

const detail = (
  appeal: QueueAppeal,
  subject: string,
  messages: readonly Message[],
  measure: MemberMeasure | null,
): AppealDetail => ({
  appeal: {
    ...appeal,
    subject,
    requesterUserId: MEMBER_ID,
    closedAt: null,
    statusChangedAt: appeal.lastMessageAt,
    decision: null,
  },
  messages: [...messages],
  reportId: null,
  measure,
  withdrawn: false,
  participation: { participantId: 'participant-story', seasonName: '2027년 1학기' },
});

const [hidden, revoked] = memberMeasures.measures as [MemberMeasure, MemberMeasure];

/** Against a suspension without an end: every decision is open. */
export const suspensionAppeal = detail(
  openAppeals[3]!,
  '이용 정지를 다시 봐 주세요',
  [
    message(
      'e501',
      '신고된 대화는 앞부분이 잘려 있어요. 장난으로 주고받던 말이고, 바로 뒤에 사과도 했습니다.\n\n대화 전체를 봐 주세요.',
      openAppeals[3]!.createdAt,
    ),
  ],
  openEnded,
);

/** Past its deadline, in its second round. */
export const overdueAppeal = detail(
  openAppeals[0]!,
  '경고를 받은 이유를 모르겠어요',
  [
    message('e511', '광고 글을 쓴 적이 없습니다.', openAppeals[0]!.createdAt),
    message(
      'e512',
      '어떤 글을 말씀하시는지 알려 주시면 다시 확인하겠습니다.',
      '2026-12-16T01:00:00.000Z',
      '시험 운영자',
    ),
    message('e513', '시즌 소개에 쓴 동아리 이야기요.', openAppeals[0]!.lastMessageAt),
  ],
  memberMeasures.measures[2]!,
);

/** Against a hidden introduction: it stays hidden or is given back. */
export const hiddenTextAppeal = detail(
  { ...openAppeals[1]!, status: 'OPEN' },
  '소개 글을 되돌려 주세요',
  [message('e521', '특정 집단을 말한 글이 아닙니다.', openAppeals[1]!.createdAt)],
  hidden,
);

/** Against a replaced nickname: the temporary one stays, or the one before comes back. */
export const nicknameAppeal = detail(
  { ...openAppeals[1]!, status: 'OPEN' },
  '닉네임을 되돌려 주세요',
  [message('e525', '다른 뜻으로 쓴 말이에요.', openAppeals[1]!.createdAt)],
  nicknameMeasures.measures[0]!,
);

/** An operator took the measure back before the appeal was decided. */
export const revokedMeasureAppeal = detail(
  openAppeals[3]!,
  '정지를 풀어 주세요',
  [message('e531', '학생증을 다시 냈습니다.', openAppeals[3]!.createdAt)],
  revoked,
);

export const erasedMeasureAppeal: AppealDetail = { ...revokedMeasureAppeal, measure: null };

export const reportResultAppeal: AppealDetail = {
  ...detail(
    openAppeals[2]!,
    '신고 결과를 다시 봐 주세요',
    [message('e541', '대화 전체를 봐 주세요.', openAppeals[2]!.createdAt)],
    null,
  ),
  reportId: id('5b70e1a2', 'f001'),
  participation: null,
};

const DECIDED_AT = '2026-12-23T03:10:00.000Z';
const lifted: MemberMeasure = {
  ...openEnded,
  state: 'REVOKED',
  closedAt: DECIDED_AT,
  closeReason: '대화 전체를 보니 장난으로 주고받은 말이었음',
  replacementSteps: null,
};

const decided = (
  outcome: BackofficeAppealDecisionResponse['decision']['outcome'],
  measure: MemberMeasure,
): BackofficeAppealDecisionResponse => ({
  ticketId: suspensionAppeal.appeal.id,
  status: 'CLOSED',
  closedAt: DECIDED_AT,
  statusChangedAt: DECIDED_AT,
  decision: { outcome, decidedAt: DECIDED_AT },
  measure,
  nicknameRestore: null,
});
export const appealUpheld = decided('UPHELD', openEnded);
export const appealRevoked = decided('REVOKED', lifted);
export const appealChanged = decided('CHANGED', {
  ...lifted,
  state: 'REPLACED',
  closeReason: '대화 전체를 보고 정도를 낮춤',
} as MemberMeasure);

export const nicknameAppealRevoked = (
  nicknameRestore: NicknameRestoreOutcome,
): BackofficeAppealDecisionResponse => ({
  ...decided('REVOKED', nicknameRestored(nicknameRestore).measures[0]!),
  ticketId: nicknameAppeal.appeal.id,
  nicknameRestore,
});

export const decidedAppeal: AppealDetail = {
  ...suspensionAppeal,
  appeal: {
    ...suspensionAppeal.appeal,
    status: 'CLOSED',
    lastMessageAt: DECIDED_AT,
    closedAt: DECIDED_AT,
    statusChangedAt: DECIDED_AT,
    decision: appealRevoked.decision,
  },
  messages: [
    ...suspensionAppeal.messages,
    message(
      'e502',
      '대화 전체를 다시 확인했습니다. 위협으로 볼 말이 아니어서 이용 정지를 취소했습니다.',
      DECIDED_AT,
      '문의 담당',
    ),
  ],
  measure: lifted,
};

/** The same kind of appeal on the inquiry screen, where only a question to the member goes out. */
export const measureAppealTicket: BackofficeSupportTicketDetailResponse = {
  ticket: {
    id: suspensionAppeal.appeal.id,
    category: 'APPEAL',
    appealCategory: 'SANCTION',
    status: 'OPEN',
    createdAt: suspensionAppeal.appeal.createdAt,
    lastMessageAt: suspensionAppeal.appeal.lastMessageAt,
    privacyRequestDueAt: null,
    subject: suspensionAppeal.appeal.subject,
    requesterUserId: MEMBER_ID,
    relatedEntityId: 'sanction.story',
    closedAt: null,
    statusChangedAt: suspensionAppeal.appeal.statusChangedAt,
  },
  messages: suspensionAppeal.messages,
};

export { RENDERED_AT as APPEALS_DRAWN_AT };
