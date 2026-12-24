import { loadCopy } from '../../ui/model/loadCopy';
import { serviceInquiryAddress } from '../../ui/model/serviceNotices';

// The restricted member's page (/restricted): what the measure is, why, until when, the one appeal and the ways that
// stay open. Nothing of the reporter, the report, the severity or the operator's note (incident-enforcement.md).
export const restrictedCopy = {
  // The title until the session says which restriction it is.
  loadingTitle: '정지 안내',
  suspended: {
    title: '계정 이용이 정지됐어요',
    until: (when: string) => `${when}까지 이용이 정지돼요`,
    openEnded: '정지 해제 시점은 운영팀 검토 후 안내해 드려요',
    detail: '정지 기간에는 룸메 찾기, 매칭, 채팅을 이용할 수 없어요.',
    after: '정지가 해제되면 별도 신청 없이 다시 이용할 수 있어요.',
    openEndedAfter: '정지가 해제되면 이메일로 안내해 드려요.',
  },
  banned: {
    title: '영구 이용 정지된 계정이에요',
    detail: '이 계정으로는 룸메 찾기, 매칭, 채팅을 더 이상 이용할 수 없어요.',
  },
  badge: { suspended: '정지 중', banned: '영구 정지' },
  content: '조치 내용',
  kind: '조치',
  reason: '이유',
  start: '시작',
  end: '정지 해제',
  noEnd: '검토 후 안내',
  basis: '근거',
  others: '함께 진행 중인 조치',
  appeal: {
    title: '이의 신청',
    hint: '조치에 동의하지 않으면 이의를 신청해 주세요. 운영팀이 다시 검토하고 7일 안에 결과를 알려 드려요.',
    once: '이의 신청은 조치마다 한 번만 할 수 있어요.',
    noLimit: '신청 기한은 없어요.',
    action: '이의 신청하기',
    written: '보낸 이의 신청',
    sent: (when: string) => `${when} 보냄`,
    reviewing:
      '검토하고 있어요. 7일 안에 결과를 알려 드려요. 추가로 전달할 내용은 이의 신청에 이어서 작성해 주세요.',
    asked: '운영팀이 추가 확인을 요청했어요. 이의 신청에서 답변해 주세요.',
    reviewed: '검토를 마쳤어요. 결과는 이의 신청에서 확인해 주세요.',
    reviewingBadge: '검토 중',
    askedBadge: '답변 필요',
    reviewedBadge: '검토 마침',
  },
  ways: {
    title: '지금 할 수 있는 일',
    inquiries: '내 문의',
    inquiriesDetail: '보낸 문의와 답변을 확인해요',
    privacy: '개인정보 요청',
    privacyDetail: '내 정보의 열람이나 정정을 요청해요',
    withdraw: '탈퇴 요청',
    withdrawDetail: '운영팀이 확인하고 처리해요',
    notices: '공지',
    faq: '자주 묻는 질문',
  },
  load: loadCopy('조치 내용을'),
  // The service has no measure for the restriction, which only a broken record leaves: reading again is no help for long.
  unknown: {
    title: '조치 내용을 불러오지 못했어요',
    detail: `잠시 후 다시 시도해 주세요. 계속 보이지 않으면 문의 메일(${serviceInquiryAddress})로 알려 주세요.`,
  },
} as const;

export const withdrawalCopy = {
  title: '탈퇴 요청',
  description: '보내기 전에 아래 내용을 확인해 주세요.',
  facts: {
    review: '운영팀이 확인하고 10일 안에 처리하거나, 바로 할 수 없으면 언제 되는지 알려 드려요.',
    identity: '닉네임·프로필·생활 패턴을 바로 알아볼 수 없게 처리해요. 되돌릴 수 없어요.',
    records: '제재 기록과 이의 신청은 처리방침이 정한 기간 동안 따로 보관해요.',
  },
  suspended: {
    title: '탈퇴해도 정지 기간은 그대로 적용돼요',
    detail: '정지 기간에는 같은 학교 이메일로 다시 가입할 수 없어요.',
  },
  banned: {
    title: '탈퇴해도 3년 동안 다시 가입할 수 없어요',
    detail: '같은 학교 이메일로 다시 가입하는 것이 탈퇴한 날부터 3년 동안 제한돼요.',
  },
  agree: '위 내용을 확인했어요',
  agreeMissing: '내용을 확인한 뒤 체크해 주세요.',
  submit: '탈퇴 요청 보내기',
  submitting: '보내는 중',
  // What the request says in the inquiry it makes; the operators and the member both read it there.
  inquiry: { subject: '탈퇴 요청', body: '계정 탈퇴를 요청해요. 탈퇴 전 안내를 모두 확인했어요.' },
  failed: {
    title: '탈퇴 요청을 보내지 못했어요',
    detail: '잠시 후 다시 보내 주세요.',
  },
  network: {
    title: '탈퇴 요청을 보내지 못했어요',
    detail: '네트워크를 확인한 뒤 다시 보내 주세요.',
  },
  limited: {
    title: '지금은 요청을 더 보낼 수 없어요',
    detail: (when: string) => `${when}부터 다시 보낼 수 있어요.`,
  },
} as const;
