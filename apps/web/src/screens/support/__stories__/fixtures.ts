import type { Picking } from '@/screens/ui/list';
import type { FaqEntry, InquiryDetail, InquiryGroups, InquiryRow } from '../model/supportRows';

// Story fixtures of the help center: four FAQ entries, the member's inquiries in different states, one inquiry's
// messages, and an appeal of each kind. The FAQ's text is made up for the stories.
export const faqs: FaqEntry[] = [
  {
    id: 'f1',
    category: 'SEASON',
    question: '시즌 신청서를 낸 뒤에 고칠 수 있나요?',
    answer:
      '신청 기간 안에는 시즌 화면에서 다시 고칠 수 있어요. 기간이 끝난 뒤에는 고칠 수 없어요.',
  },
  {
    id: 'f2',
    category: 'MATCHING',
    question: '매칭 요청은 몇 번까지 보낼 수 있나요?',
    answer: '한 시즌에 보낼 수 있는 요청 수는 시즌 안내에 적혀 있어요.',
  },
  {
    id: 'f3',
    category: 'ACCOUNT',
    question: '비밀번호가 기억나지 않아요.',
    answer: '로그인 화면의 비밀번호 찾기에서 학교 메일로 받은 코드로 새 비밀번호를 정할 수 있어요.',
  },
  {
    id: 'f4',
    category: 'REPORT_OR_BLOCK',
    question: '신고하면 어떻게 처리되나요?',
    answer: '운영팀이 신고 내용을 확인하고, 처리 상태가 바뀌면 알림으로 알려 드려요.',
  },
];

/** As many questions as the help center has now, for the room their list takes. */
export const usualFaqs: FaqEntry[] = Array.from({ length: 11 }, (_, at) => ({
  ...faqs[at % faqs.length]!,
  id: `u${at}`,
}));

export const inquiries: InquiryRow[] = [
  {
    id: 't-104',
    category: 'SEASON',
    subject: '시즌 신청서를 다시 고칠 수 있나요?',
    status: 'WAITING_USER',
    lastAt: '12분 전',
  },
  {
    id: 't-097',
    category: 'BUG',
    subject: '프로필 사진이 올라가지 않아요',
    status: 'RESOLVED',
    lastAt: '12월 10일',
  },
  {
    id: 't-090',
    category: 'ACCOUNT',
    subject: '비밀번호 재설정 메일이 오지 않아요',
    status: 'CLOSED',
    lastAt: '12월 2일',
  },
  {
    id: 't-088',
    category: 'ACCOUNT',
    subject: '학교 메일을 바꿨어요',
    status: 'CLOSED',
    lastAt: '12월 2일',
  },
  {
    id: 't-071',
    category: 'ACCOUNT',
    subject: '로그인 화면이 하얗게 보여요',
    status: 'CLOSED',
    lastAt: '25년 11월 2일',
  },
];

/** The rows in the two groups the service answers them in, with more of the closed ones when told. */
export const grouped = (rows: readonly InquiryRow[], hasMore = false): InquiryGroups => ({
  active: { rows: rows.filter(({ status }) => status !== 'CLOSED'), hasMore: false },
  closed: { rows: rows.filter(({ status }) => status === 'CLOSED'), hasMore },
});

/** The next page, of closed ones. */
export const moreInquiries: InquiryRow[] = [
  {
    id: 't-081',
    category: 'MATCHING',
    subject: '매칭 요청을 실수로 거절했어요',
    status: 'CLOSED',
    lastAt: '11월 24일',
  },
  {
    id: 't-075',
    category: 'OTHER',
    subject: '기숙사 동 정보를 바꾸고 싶어요',
    status: 'CLOSED',
    lastAt: '11월 18일',
  },
];

/** A first page of twenty, longer than a window. */
export const manyInquiries: InquiryRow[] = Array.from({ length: 20 }, (_, at) => ({
  ...inquiries[at % inquiries.length]!,
  id: `many-${at}`,
}));

export const waitingInquiry: InquiryDetail = {
  id: 't-104',
  category: 'SEASON',
  appealCategory: null,
  subject: '시즌 신청서를 다시 고칠 수 있나요?',
  status: 'WAITING_USER',
  createdAt: '12월 12일 오후 3:10',
  messages: [
    {
      id: 'm1',
      sender: 'USER',
      at: '12월 12일 오후 3:10',
      body: '신청서를 낸 뒤에 생활 습관 답을 잘못 고른 걸 알았어요. 다시 고칠 수 있나요?',
    },
    {
      id: 'm2',
      sender: 'OPERATOR',
      at: '12월 13일 오전 9:42',
      body: '신청 기간 안이라 고칠 수 있어요. 어느 문항을 고치고 싶은지 알려 주시면 방법을 안내해 드릴게요.',
    },
  ],
  appealOf: null,
};

export const openInquiry: InquiryDetail = {
  ...waitingInquiry,
  status: 'OPEN',
  messages: waitingInquiry.messages.slice(0, 1),
};
export const resolvedInquiry: InquiryDetail = {
  ...waitingInquiry,
  status: 'RESOLVED',
  messages: [
    ...waitingInquiry.messages,
    { id: 'm3', sender: 'USER', at: '12월 13일 오후 1:05', body: '취침 시각이에요.' },
    {
      id: 'm4',
      sender: 'OPERATOR',
      at: '12월 13일 오후 4:20',
      body: '시즌 화면의 신청서 고치기에서 취침 시각을 바꿀 수 있어요.',
    },
  ],
};
/** Ten messages back and forth, still open to a follow-up. */
export const grownInquiry: InquiryDetail = {
  ...resolvedInquiry,
  messages: [
    ...resolvedInquiry.messages,
    { id: 'm5', sender: 'USER', at: '12월 13일 오후 6:12', body: '바꿨어요. 고맙습니다.' },
    {
      id: 'm6',
      sender: 'USER',
      at: '12월 14일 오전 10:03',
      body: '그런데 신청서를 다시 열어 보니 취침 시각이 예전 값으로 보여요. 저장은 됐다고 나왔는데 제가 뭘 잘못한 걸까요?',
    },
    {
      id: 'm7',
      sender: 'OPERATOR',
      at: '12월 14일 오전 11:26',
      body: '불편을 드려 죄송해요. 저장된 값을 확인해 보니 바꾸신 시각으로 들어가 있어요.\n화면을 새로 고친 뒤에도 예전 값이 보이면, 쓰고 계신 기기와 브라우저 이름을 알려 주세요.',
    },
    {
      id: 'm8',
      sender: 'USER',
      at: '12월 14일 오후 12:40',
      body: '새로 고치니까 제대로 보여요. 매칭에도 바꾼 시각이 쓰이나요?',
    },
    {
      id: 'm9',
      sender: 'OPERATOR',
      at: '12월 14일 오후 2:15',
      body: '네, 신청 기간이 끝날 때의 답을 써요. 그 전까지는 몇 번이든 다시 고칠 수 있어요.',
    },
    { id: 'm10', sender: 'USER', at: '12월 14일 오후 2:31', body: '알겠습니다.' },
  ],
};
/** Closed after a long answer and a follow-up that ends in an address without a space. */
export const longInquiry: InquiryDetail = {
  ...waitingInquiry,
  status: 'CLOSED',
  messages: [
    waitingInquiry.messages[0]!,
    {
      id: 'm2',
      sender: 'OPERATOR',
      at: '12월 13일 오전 9:42',
      body: Array.from(
        { length: 60 },
        (_, index) =>
          `${index + 1}. 시즌 화면에서 신청서 고치기를 누르고 바꿀 문항을 고른 뒤 저장해 주세요. 고친 답은 바로 저장돼요.`,
      ).join('\n'),
    },
    {
      id: 'm3',
      sender: 'USER',
      at: '12월 13일 오후 1:05',
      body: `이 주소에서 멈춰요.\nhttps://dormduri.example/${'season-application-'.repeat(12)}`,
    },
  ],
};
/** Written before the limit became 50: a subject of 120 letters, and a follow-up no one has answered yet. */
export const olderInquiry: InquiryDetail = {
  ...waitingInquiry,
  status: 'WAITING_OPERATOR',
  subject:
    '같은 기숙사 후보에게 보낸 매칭 신청이 보낸 신청 목록에서 갑자기 사라졌어요 확인을 부탁드려요 어제 저녁부터 계속 그래요 화면을 껐다 켜도 같고 다른 기기에서도 같아요 무엇을 더 해 보면 되는지 알려 주시면 하겠어요',
  messages: [
    waitingInquiry.messages[0]!,
    {
      id: 'm2',
      sender: 'USER',
      at: '12월 12일 오후 5:40',
      body: '생활 습관 가운데 취침 시각이에요.',
    },
  ],
};
export const closedInquiry: InquiryDetail = { ...waitingInquiry, status: 'CLOSED' };

export const measureAppealInquiry: InquiryDetail = {
  id: 'q8',
  category: 'APPEAL',
  appealCategory: 'SANCTION',
  subject: '매칭 제한을 다시 봐 주세요',
  status: 'WAITING_USER',
  createdAt: '12월 11일 오전 10:20',
  messages: [
    {
      id: 'm1',
      sender: 'USER',
      at: '12월 11일 오전 10:20',
      body: '스팸을 보낸 적이 없어요. 같은 문장을 두 번 보낸 건 연결이 끊겨서였어요.',
    },
    {
      id: 'm2',
      sender: 'OPERATOR',
      at: '12월 12일 오후 1:30',
      body: '연결이 끊긴 때를 확인하려고 해요. 두 번째 요청을 보낸 시각을 대략 알려 주세요.',
    },
  ],
  appealOf: 'measure',
};

export const reportAppealInquiry: InquiryDetail = {
  id: 'q7',
  category: 'APPEAL',
  appealCategory: 'REPORT_RESULT',
  subject: '신고 처리 결과를 다시 봐 주세요',
  status: 'OPEN',
  createdAt: '12월 3일 오후 2:05',
  messages: [
    {
      id: 'm1',
      sender: 'USER',
      at: '12월 3일 오후 2:05',
      body: '같은 사람이 다른 요청에서도 비슷한 말을 했어요.',
    },
  ],
  appealOf: 'report',
};

/** An inquiry with more answers than a screen shows at once. */
export const longThread: InquiryDetail = {
  ...waitingInquiry,
  status: 'WAITING_OPERATOR',
  messages: Array.from({ length: 5 }, (_, round) =>
    waitingInquiry.messages.map((message) => ({ ...message, id: `${message.id}-${round}` })),
  ).flat(),
};
/** What the operators write to it while its page is open. */
export const arrivedAnswer =
  '고쳤어요.\n이제 신청서를 다시 열면 생활 습관 답을 바꿀 수 있어요. 바꾼 뒤에는 저장을 눌러 주세요.';

const noop = () => undefined;
/** The picking as a screen is given it, with these rows picked. */
export const picking = (
  ids: readonly string[] | null,
  state: Picking['state'] = 'idle',
): Picking => ({
  picked: ids && new Set(ids),
  all: ids?.length === 3,
  state,
  removals: 0,
  onStart: noop,
  onCancel: noop,
  onPick: noop,
  onPickAll: noop,
  onAsk: noop,
  onKeep: noop,
  onConfirm: noop,
});
