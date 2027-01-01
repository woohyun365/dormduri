import {
  APPEAL_DUE_DAYS,
  SUPPORT_SUBJECT_MAX_LENGTH,
  type SupportAppealCategory,
  type SupportAppealOutcome,
  type SupportTicketCategory,
  type SupportTicketStatus,
} from '@repo/shared/support';
import { loadCopy } from '../../ui/model/loadCopy';

// How soon an answer comes, said beside the public address.
const answerWithin = '보통 하루 안에 답변드려요.';

// The help center home's words (/support). A member writes an inquiry with the form; someone not logged in reads
// the FAQ and, when they cannot log in, the public inquiry address (the form for members, the FAQ and
// the address for the rest). The home and the FAQ open without a login (Owner OUX-Q13); the inquiry pages need one.
export const supportCopy = {
  title: '고객센터',
  // For a screen reader, to someone not logged in.
  description: '자주 묻는 질문을 먼저 확인하고, 해결되지 않으면 문의를 남겨 주세요.',
  write: '문의하기',
  faqEmpty: {
    title: '아직 올라온 질문이 없어요',
    detail: '궁금한 점은 문의로 남겨 주세요.',
  },
  categoriesName: '질문 분류',
  mineEmpty: {
    title: '문의 내역이 없어요',
    detail: '문의를 남기면 답변과 진행 상태를 여기서 볼 수 있어요.',
  },
  waysToWrite: {
    title: '찾는 답이 없나요?',
    login: '로그인하고 문의하기',
    // For a screen reader, with that way.
    loginDetail: '답변을 알림과 내 문의에서 볼 수 있어요.',
    mail: '메일로 문의하기',
    mailDetail: '로그인할 수 없으면 메일을 보내 주세요.',
    addressLabel: '문의 메일',
    mailReply: `답변은 보내 주신 메일 주소로 드려요. ${answerWithin}`,
  },
  // For a screen reader, before the time on an inquiry's row.
  lastMessage: '마지막 글',
  faqLoad: loadCopy('자주 묻는 질문을'),
} as const;

// Finding a question on that home, by its words or its topic (/support/faq?category=, /support/faq/[id]).
export const faqCopy = {
  all: '전체',
  closeTopics: '닫기',
  search: '질문 찾기',
  searchPlaceholder: '무엇이든 찾아보세요',
  clearSearch: '찾는 말 지우기',
  found: (count: number) => `질문 ${count}개를 찾았어요.`,
  none: {
    title: '찾는 질문이 없어요',
    detail: '다른 낱말로 찾거나 문의를 남겨 주세요.',
  },
  categoryEmpty: {
    title: '이 분류에는 아직 질문이 없어요',
    detail: '다른 분류를 보거나 문의를 남겨 주세요.',
  },
  questionMissing: {
    title: '찾는 질문이 없어요',
    detail: '질문이 바뀌었거나 정리됐을 수 있어요. 아래 질문에서 찾아보세요.',
  },
} as const;

// The member's inquiries (/support/inquiries), newest first.
export const inquiriesCopy = {
  title: '내 문의',
  /** Beside the list while none of it is open. */
  unchosen: '선택한 문의가 없어요',
  more: '더 보기',
  loadingMore: '불러오는 중',
  moreFailed: {
    title: '다음 문의를 불러오지 못했어요',
    detail: '네트워크를 확인한 뒤 더 보기를 다시 눌러 주세요.',
  },
  load: loadCopy('내 문의를'),
} as const;

// Writing an inquiry (/support/inquiries/new) and an appeal (the same form with the record it is about, OUX-Q3).
export const inquiryFormCopy = {
  title: '문의하기',
  appealTitle: '이의 신청',
  appealDescription: {
    measure: `조치에 동의하지 않는 이유를 적어 주세요. 운영팀이 다시 검토하고 ${APPEAL_DUE_DAYS}일 안에 결과를 알려 드립니다.`,
    report: `신고 처리 결과에 동의하지 않는 이유를 적어 주세요. 운영팀이 다시 검토하고 ${APPEAL_DUE_DAYS}일 안에 결과를 알려 드립니다.`,
  },
  // The appeal of a measure is one (IE-R9); a report's result is appealed as before.
  appealOnce: '이의 신청은 조치마다 한 번만 할 수 있습니다.',
  category: '무엇에 대한 문의인가요?',
  categoryMissing: '문의 분류를 골라 주세요.',
  appealCategory: '이의 신청 종류',
  appealCategoryMissing: '이의 신청 종류를 골라 주세요.',
  subject: '제목',
  subjectHint: (count: number) => `${count} / ${SUPPORT_SUBJECT_MAX_LENGTH}자`,
  subjectTooLong: `제목은 ${SUPPORT_SUBJECT_MAX_LENGTH}자까지 쓸 수 있어요.`,
  subjectMissing: '제목을 적어 주세요.',
  body: '내용',
  bodyHint: (count: number, limit: number) =>
    `${count.toLocaleString('ko-KR')} / ${limit.toLocaleString('ko-KR')}자`,
  bodyTooLong: (limit: number) => `내용은 ${limit.toLocaleString('ko-KR')}자까지 쓸 수 있어요.`,
  bodyMissing: '내용을 적어 주세요.',
  bodyPlaceholder: '언제, 어떤 화면에서, 무엇이 있었는지 적어 주시면 더 빨리 확인할 수 있어요',
  emailConsent: '답변이 오면 학교 이메일로도 알려 주세요',
  submit: '문의 보내기',
  appealSubmit: '이의 신청 보내기',
  submitting: '보내는 중',
  failed: {
    title: '문의를 보내지 못했어요',
    detail: '잠시 후 다시 보내 주세요.',
  },
  network: {
    title: '문의를 보내지 못했어요',
    detail: '네트워크를 확인한 뒤 다시 보내 주세요.',
  },
  relatedMissing: {
    title: '이의 신청할 대상을 찾지 못했어요',
    detail: '고객센터에서 새 문의로 남겨 주세요.',
  },
  alreadyAppealed: {
    title: '이미 이의를 신청한 조치입니다',
    detail: '보낸 이의 신청은 내 문의에서 볼 수 있습니다.',
  },
  appealFinal: {
    title: '이의 신청 결과로 변경된 조치라 이의를 신청할 수 없습니다',
    detail: '보낸 이의 신청은 내 문의에서 볼 수 있습니다.',
  },
  limited: {
    title: '지금은 문의를 더 보낼 수 없어요',
    detail: (when: string) => `${when}부터 다시 보낼 수 있어요.`,
  },
} as const;

export const appealCategoryLabels: Record<SupportAppealCategory, string> = {
  SANCTION: '이용 제한 조치',
  TEMPORARY_RESTRICTION: '임시 제한',
  REPORT_RESULT: '신고 처리 결과',
  CONTENT_ACTION: '게시물·대화 조치',
};

// One inquiry (/support/inquiries/[id]): its text, the answers and the follow-ups in order, and the way to write more
// while it is open. A follow-up is called the same in the list and over its box (Owner 2026-12-26).
export const inquiryDetailCopy = {
  /** The part of the page that scrolls, for a screen reader. */
  talk: '문의 대화',
  title: '문의 내용',
  back: '내 문의',
  // Told over the page when it is sent, and what comes next on the inquiry's page.
  sent: { inquiry: '문의를 보냈어요', appeal: '이의 신청을 접수했습니다' },
  next: {
    inquiry: '답변이 오면 알림으로 알려 드려요.',
    appeal: `${APPEAL_DUE_DAYS}일 안에 결과를 알림으로 알려 드립니다.`,
  },
  // A suspended or banned member cannot open the notifications, so the line promises none.
  restrictedNext: { inquiry: null, appeal: `${APPEAL_DUE_DAYS}일 안에 결과를 알려 드립니다.` },
  appealOf: { measure: '이의 신청한 조치', report: '이의 신청한 신고 결과' },
  appealLoad: {
    measure: loadCopy('이의 신청한 조치를'),
    report: loadCopy('이의 신청한 신고 결과를'),
  },
  // For a screen reader, when the operators did something with the inquiry while it is open.
  answered: '새 답변이 왔어요.',
  showAnswer: '새 답변 보기',
  ended: { RESOLVED: '문의가 답변 완료로 바뀌었어요.', CLOSED: '문의가 닫혔어요.' },
  text: '문의 내용',
  answers: '답변',
  sender: { USER: '추가 문의', OPERATOR: '운영팀', SYSTEM: '안내' },
  waitingUser: {
    title: '운영팀이 확인을 요청했어요',
    detail: '운영팀의 답변을 읽고 아래에 답해 주세요.',
  },
  closed: {
    reason: '닫힌 문의라 더 쓸 수 없어요.',
    action: '새 문의 남기기',
  },
  unsent: {
    reason: '문의가 닫혀서 보낼 수 없어요.',
    action: '새 문의로 이어 쓰기',
  },
  // A withdrawal request closed the same way: no new inquiry asks for it, only the page the member withdraws on.
  unsentWithdrawal: {
    request: {
      reason: '문의가 닫혀서 보낼 수 없어요. 이 글은 새 탈퇴 요청에 함께 보내지 않아요.',
      action: '탈퇴 다시 요청하기',
    },
    delete: {
      reason: '문의가 닫혀서 보낼 수 없어요. 이제 탈퇴 화면에서 바로 탈퇴할 수 있어요.',
      action: '탈퇴 화면으로 가기',
    },
  },
  reply: '추가 문의',
  replyPlaceholder: '더 궁금한 점을 적어 주세요',
  replyMissing: '추가 문의를 적어 주세요.',
  replySend: '보내기',
  replySending: '보내는 중',
  replyFailed: {
    title: '추가 문의를 보내지 못했어요',
    detail: '잠시 후 다시 보내 주세요.',
  },
  replyLimited: {
    title: '지금은 추가 문의를 더 보낼 수 없어요',
    detail: (when: string) => `${when}부터 다시 보낼 수 있어요.`,
  },
  mail: {
    title: '답변을 메일로도 받기',
    failed: {
      title: '메일 답변 설정을 바꾸지 못했어요',
      detail: '잠시 후 다시 눌러 주세요.',
    },
  },
  load: loadCopy('문의를'),
  missing: {
    title: '문의를 찾을 수 없어요',
    detail: '내 문의에서 다시 골라 주세요.',
    action: '내 문의 보기',
  },
} as const;

// What the operators decided on an appeal against a measure, on the measure's page, the restriction's page and the
// appeal's own thread. The answer itself is in the thread. It bears on the member's rights, so it speaks formally
// (fe.ds.copy-style).
export const appealDecisionCopy = {
  badge: '검토 마침',
  title: {
    UPHELD: '검토 결과, 조치가 유지됩니다',
    REVOKED: '검토 결과, 조치를 취소했습니다',
    CHANGED: '검토 결과, 조치를 변경했습니다',
  } satisfies Record<SupportAppealOutcome, string>,
  answer: '자세한 답변은 보낸 이의 신청에서 확인해 주세요.',
  after: {
    UPHELD: '이 조치에는 이의를 더 신청할 수 없습니다.',
    REVOKED: null,
    // The new measure's page says whether it takes an appeal: one that replaced the old before the decision does.
    CHANGED: null,
  } satisfies Record<SupportAppealOutcome, string | null>,
  /** On a measure that came from such a decision, in the place of the way to appeal. */
  takesNone: '이의 신청 결과로 변경된 조치라 이의를 신청할 수 없습니다.',
} as const;

export const supportCategoryLabels: Record<SupportTicketCategory, string> = {
  ACCOUNT: '계정',
  SEASON: '시즌',
  MATCHING: '매칭',
  REPORT_OR_BLOCK: '신고·차단',
  APPEAL: '이의 신청',
  PRIVACY_REQUEST: '개인정보 요청',
  BUG: '오류 신고',
  OTHER: '기타',
};

export const supportStatusLabels: Record<SupportTicketStatus, string> = {
  OPEN: '접수됨',
  WAITING_OPERATOR: '답변 준비 중',
  WAITING_USER: '확인 필요',
  RESOLVED: '답변 완료',
  CLOSED: '닫힘',
};
