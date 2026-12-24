import type {
  SupportAppealCategory,
  SupportTicketCategory,
  SupportTicketStatus,
} from '@repo/shared/support';
import { loadCopy } from '../../ui/model/loadCopy';

// How soon an answer comes, said beside the public address and on the writing page.
const answerWithin = '보통 하루 안에 답변드려요.';

// The help center home's words (/support). A member writes an inquiry with the form; someone not logged in reads
// the FAQ and, when they cannot log in, the public inquiry address (the form for members, the FAQ and
// the address for the rest). The home and the FAQ open without a login (Owner OUX-Q13); the inquiry pages need one.
export const supportCopy = {
  title: '고객센터',
  description: '자주 묻는 질문을 먼저 확인하고, 해결되지 않으면 문의를 남겨 주세요.',
  // A suspended or banned member writes from the restriction's page, not from here (AU-R164).
  restrictedDescription: '자주 묻는 질문과 내 문의를 볼 수 있어요.',
  write: '문의하기',
  faq: '자주 묻는 질문',
  faqAll: '전체 보기',
  faqEmpty: {
    title: '아직 올라온 질문이 없어요',
    detail: '궁금한 점은 문의로 남겨 주세요.',
  },
  categoriesName: '질문 분류',
  mine: '내 문의',
  mineAll: '전체 보기',
  mineEmpty: {
    title: '남긴 문의가 없어요',
    detail: '문의를 남기면 답변과 진행 상태를 여기서 볼 수 있어요.',
  },
  waysToWrite: {
    title: '찾는 답이 없나요?',
    name: '문의하는 방법',
    formDetail: '문의를 남기면 운영팀이 확인하고 답해 드려요.',
    login: '로그인하고 문의하기',
    loginDetail: '답변을 알림과 내 문의에서 볼 수 있어요.',
    mail: '메일로 문의하기',
    mailDetail: '로그인할 수 없으면 메일을 보내 주세요.',
    addressLabel: '문의 메일',
    mailReply: `답변은 보내 주신 메일 주소로 드려요. ${answerWithin}`,
  },
  lastMessage: (when: string) => `마지막 글 ${when}`,
  faqLoad: loadCopy('자주 묻는 질문을'),
  mineLoad: loadCopy('내 문의를'),
} as const;

// The FAQ page (/support/faq): every question by its kind, and the way to write when none answers.
export const faqCopy = {
  title: '자주 묻는 질문',
  description: '분류를 고르면 그 분류의 질문만 보여요.',
  all: '전체',
  back: '고객센터',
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
  description: '남긴 문의의 진행 상태와 답변을 확인해요.',
  back: '고객센터',
  more: '더 보기',
  loadingMore: '불러오는 중',
  moreFailed: {
    title: '다음 문의를 불러오지 못했어요',
    detail: '네트워크를 확인한 뒤 더 보기를 다시 눌러 주세요.',
  },
  load: loadCopy('내 문의를'),
} as const;

const keptText = '적은 내용은 그대로 있어요.';

// Writing an inquiry (/support/inquiries/new) and an appeal (the same form with the record it is about, OUX-Q3).
export const inquiryFormCopy = {
  title: '문의하기',
  appealTitle: '이의 신청',
  description: `${answerWithin} 답변은 내 문의와 알림에서 볼 수 있어요.`,
  restrictedDescription: `${answerWithin} 답변은 내 문의에서 볼 수 있어요.`,
  appealDescription: {
    measure:
      '조치에 동의하지 않는 이유를 적어 주세요. 운영팀이 다시 검토하고 7일 안에 결과를 알려 드려요.',
    report:
      '신고 처리 결과에 동의하지 않는 이유를 적어 주세요. 운영팀이 다시 검토하고 7일 안에 결과를 알려 드려요.',
  },
  // The appeal of a measure is one (IE-R9); a report's result is appealed as before.
  appealOnce: '이의 신청은 조치마다 한 번만 할 수 있어요.',
  back: '고객센터',
  category: '문의 분류',
  categoryPlaceholder: '분류 고르기',
  categoryMissing: '문의 분류를 골라 주세요.',
  appealCategory: '이의 신청 종류',
  appealCategoryPlaceholder: '종류 고르기',
  appealCategoryMissing: '이의 신청 종류를 골라 주세요.',
  pickerTitle: (label: string) => `${label} 선택`,
  pickerClose: '닫기',
  related: {
    measure: {
      label: '이의 신청할 조치',
      detail: '보고 있던 조치에 대한 이의로 함께 보내요.',
    },
    report: {
      label: '이의 신청할 신고 결과',
      detail: '보고 있던 신고의 처리 결과에 대한 이의로 함께 보내요.',
    },
  },
  subject: '제목',
  subjectHint: '120자까지 쓸 수 있어요.',
  subjectMissing: '제목을 적어 주세요.',
  body: '내용',
  bodyHint: (count: number) => `${count.toLocaleString('ko-KR')} / 4,000자`,
  bodyMissing: '내용을 적어 주세요.',
  bodyPlaceholder: '언제, 어떤 화면에서, 무엇이 있었는지 적어 주시면 더 빨리 확인할 수 있어요.',
  emailConsent: '답변이 오면 학교 이메일로도 알려 주세요',
  emailConsentHint: '알림함에는 언제나 알려 드려요.',
  restrictedEmailConsentHint:
    '정지된 동안에는 알림함을 열 수 없어요. 답변은 정지 안내에서도 볼 수 있어요.',
  submit: '문의 보내기',
  appealSubmit: '이의 신청 보내기',
  submitting: '보내는 중',
  failed: {
    title: '문의를 보내지 못했어요',
    detail: `${keptText} 잠시 후 다시 보내 주세요.`,
  },
  network: {
    title: '문의를 보내지 못했어요',
    detail: `${keptText} 네트워크를 확인한 뒤 다시 보내 주세요.`,
  },
  relatedMissing: {
    title: '이의 신청할 대상을 찾지 못했어요',
    detail: `대상이 없어졌거나 내 계정의 기록이 아니에요. ${keptText} 고객센터에서 새 문의로 남겨 주세요.`,
  },
  alreadyAppealed: {
    title: '이미 이의를 신청한 조치예요',
    detail: `이의 신청은 조치마다 한 번만 할 수 있어요. ${keptText} 보낸 이의 신청은 내 문의에서 볼 수 있어요.`,
  },
  limited: {
    title: '지금은 문의를 더 보낼 수 없어요',
    detail: (when: string) =>
      `짧은 시간에 여러 문의를 남기셨어요. ${when}부터 다시 보낼 수 있어요. ${keptText}`,
  },
} as const;

export const appealCategoryLabels: Record<SupportAppealCategory, string> = {
  SANCTION: '이용 제한 조치',
  TEMPORARY_RESTRICTION: '임시 제한',
  REPORT_RESULT: '신고 처리 결과',
  CONTENT_ACTION: '게시물·대화 조치',
};

// One inquiry (/support/inquiries/[id]): the messages in order and the way to answer while it is open.
export const inquiryDetailCopy = {
  title: '문의 내용',
  back: '내 문의',
  sent: '문의를 보냈어요. 답변이 오면 알림으로 알려 드려요.',
  appealSent: '이의 신청을 보냈어요. 7일 안에 결과를 알림으로 알려 드려요.',
  // A suspended or banned member cannot open the notifications, so the sent line names the page they can open.
  restrictedSent: {
    inquiry: '문의를 보냈어요. 답변은 정지 안내의 내 문의에서 볼 수 있어요.',
    appeal: '이의 신청을 보냈어요. 7일 안에 검토하고, 결과는 정지 안내에서 볼 수 있어요.',
  },
  appealOf: { measure: '이의 신청한 조치', report: '이의 신청한 신고 결과' },
  thread: '주고받은 내용',
  sender: { USER: '나', OPERATOR: '운영팀', SYSTEM: '안내' },
  waitingUser: {
    title: '운영팀이 확인을 요청했어요',
    detail: '운영팀의 글을 읽고 답글을 남겨 주세요.',
  },
  closed: {
    reason: '닫힌 문의라 답글을 쓸 수 없어요.',
    action: '새 문의 남기기',
  },
  unsent: {
    reason: '문의가 닫혀서 보내지 못했어요.',
    action: '새 문의로 이어 쓰기',
  },
  reply: '답글',
  replyPlaceholder: '답글을 적어 주세요.',
  replyMissing: '답글을 적어 주세요.',
  replySend: '답글 보내기',
  replySending: '보내는 중',
  replyFailed: {
    title: '답글을 보내지 못했어요',
    detail: `${keptText} 잠시 후 다시 보내 주세요.`,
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
    detail: '지워졌거나 내 계정으로 남긴 문의가 아니에요. 내 문의 목록에서 다시 골라 주세요.',
    action: '내 문의 보기',
  },
  created: (when: string) => `${when} 접수`,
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
